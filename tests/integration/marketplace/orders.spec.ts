import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import { paymentReleaseService } from '@/domains/marketplace/orders/orders.module';
import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/prisma';

import { MarketplaceFixtures, type TestUser } from './marketplace-fixtures';

const app = createApp();
const MARKER = `pedidos-${crypto.randomUUID().slice(0, 8)}`;
const fixtures = new MarketplaceFixtures(MARKER);
const VALID_CPF = '234.567.891-73';
let seller: TestUser;

interface Placed {
  order: { id: string; code: number; status: string; totalAmount: string };
  checkoutUrl: string;
}

const placeOrder = (buyer: TestUser, body: Record<string, unknown>) =>
  request(app).post('/api/v1/orders').set('Authorization', `Bearer ${buyer.token}`).send(body);
const errorOf = (res: request.Response) => (res.body as { error: string }).error;

async function buyerWithHome(key: string, data = {}) {
  const buyer = await fixtures.createUser(key, 'CUSTOMER', data);
  return { buyer, addressId: await fixtures.createAddress(buyer, { zipCode: '01310-200' }) };
}

beforeAll(async () => {
  await fixtures.setup();
  seller = await fixtures.createUser('tiago', 'SELLER');
  await fixtures.createAddress(seller, { zipCode: '04538-132' });
});

afterAll(() => fixtures.cleanup());

describe('POST /api/v1/orders', () => {
  it('CA2: grava o pedido com número, o pagamento PENDING com a sessão e reserva a carta', async () => {
    const listingId = await fixtures.createListing(seller);
    const { buyer, addressId } = await buyerWithHome('ana');

    const res = await placeOrder(buyer, {
      listingId,
      addressId,
      shippingServiceId: '2',
      cpf: VALID_CPF,
    });

    const { order, checkoutUrl } = (res.body as { data: Placed }).data;
    const stored = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { payment: true },
    });
    const listing = await prisma.listing.findUniqueOrThrow({ where: { id: listingId } });
    const user = await prisma.user.findUniqueOrThrow({ where: { id: buyer.id } });
    expect(res.status).toBe(201);
    expect(order).toMatchObject({ status: 'AWAITING_PAYMENT', totalAmount: '1788.40' });
    expect(order.code).toBeGreaterThan(0);
    expect(checkoutUrl).toContain(`/pedidos/${order.id}/pagamento?retorno=sucesso`);
    expect(stored).toMatchObject({
      quantity: 1,
      shippingMethod: 'Correios SEDEX',
      shippingService: '2',
    });
    expect(stored.payment).toMatchObject({ method: 'CREDIT_CARD', status: 'PENDING' });
    expect(stored.payment?.gatewayReference).toMatch(/^cs_fake_/);
    expect(listing.availableQuantity).toBe(0);
    expect(user.cpf).toBe('23456789173');
  });

  it('CA9: duas compras da última unidade ao mesmo tempo: uma cria o pedido, a outra recebe 422', async () => {
    const listingId = await fixtures.createListing(seller);
    const first = await buyerWithHome('bruno', { cpf: '34567891228' });
    const second = await buyerWithHome('carla', { cpf: '45678912364' });
    const body = { listingId, shippingServiceId: '1' };

    const responses = await Promise.all([
      placeOrder(first.buyer, { ...body, addressId: first.addressId }),
      placeOrder(second.buyer, { ...body, addressId: second.addressId }),
    ]);

    expect(responses.map(({ status }) => status).sort()).toEqual([201, 422]);
    expect(responses.map(errorOf)).toContain('LISTING_UNAVAILABLE');
    expect(await prisma.order.count({ where: { listingId } })).toBe(1);
  });

  it('CA27: CPF de outra conta responde 409 CPF_TAKEN e não cria o pedido nem baixa o estoque', async () => {
    const listingId = await fixtures.createListing(seller);
    await fixtures.createUser('dono', 'CUSTOMER', { cpf: '56789123482' });
    const { buyer, addressId } = await buyerWithHome('diego');

    const res = await placeOrder(buyer, {
      listingId,
      addressId,
      shippingServiceId: '2',
      cpf: '567.891.234-82',
    });

    const listing = await prisma.listing.findUniqueOrThrow({ where: { id: listingId } });
    expect([res.status, errorOf(res)]).toEqual([409, 'CPF_TAKEN']);
    expect(await prisma.order.count({ where: { listingId } })).toBe(0);
    expect(listing.availableQuantity).toBe(1);
  });

  it('CA5: sem CPF no cadastro e sem informar responde 400 no campo cpf', async () => {
    const listingId = await fixtures.createListing(seller);
    const { buyer, addressId } = await buyerWithHome('elisa');

    const res = await placeOrder(buyer, { listingId, addressId, shippingServiceId: '2' });

    expect(res.status).toBe(400);
    expect((res.body as { details: { field: string }[] }).details[0]?.field).toBe('cpf');
  });

  it('CA8: o próprio anúncio responde 422 OWN_LISTING', async () => {
    const listingId = await fixtures.createListing(seller);
    const addressId = await fixtures.createAddress(seller, { isPrimary: false, label: 'Outro' });

    const res = await placeOrder(seller, {
      listingId,
      addressId,
      shippingServiceId: '2',
      cpf: VALID_CPF,
    });

    expect([res.status, errorOf(res)]).toEqual([422, 'OWN_LISTING']);
  });

  it('CA13: sem token responde 401', async () => {
    expect((await request(app).post('/api/v1/orders').send({})).status).toBe(401);
  });
});

describe('job release-payments contra o banco (CCD110, R8 e R10)', () => {
  const DAY_IN_MS = 24 * 60 * 60 * 1000;
  const daysAgo = (days: number) => new Date(Date.now() - days * DAY_IN_MS);
  let repasse: TestUser;
  let buyerId: string;
  let addressId: string;

  async function deliveredOrder(data: Partial<Prisma.OrderUncheckedCreateInput>) {
    const order = await prisma.order.create({
      data: {
        listingId: await fixtures.createListing(repasse),
        buyerId,
        sellerId: repasse.id,
        shippingAddressId: addressId,
        itemsAmount: '10.99',
        shippingAmount: '22.90',
        totalAmount: '33.89',
        shippingMethod: 'Correios PAC',
        status: 'DELIVERED',
        paidAt: daysAgo(12),
        ...data,
        payment: {
          create: {
            method: 'CREDIT_CARD',
            value: '33.89',
            status: 'APPROVED',
            chargeId: `ch_${crypto.randomUUID()}`,
          },
        },
      },
    });
    return order.id;
  }

  const orderOf = (id: string) => prisma.order.findUniqueOrThrow({ where: { id } });

  beforeAll(async () => {
    repasse = await fixtures.createUser('repasse', 'SELLER', {
      stripeAccountId: `acct_fake_${MARKER}`,
      stripeAccountStatus: 'READY',
    });
    const home = await buyerWithHome('compradora');
    buyerId = home.buyer.id;
    addressId = home.addressId;
  });

  it('CA7, CA5 e CA9: libera o vencido e a falha registrada, e deixa o que está no prazo, o relatado e o excluído', async () => {
    const ids = {
      due: await deliveredOrder({ deliveredAt: daysAgo(8) }),
      onTime: await deliveredOrder({ deliveredAt: daysAgo(6) }),
      failed: await deliveredOrder({ deliveredAt: daysAgo(1), releaseFailedAt: daysAgo(0.5) }),
      reported: await deliveredOrder({ deliveredAt: daysAgo(9), problemReportedAt: daysAgo(8) }),
      deleted: await deliveredOrder({ deliveredAt: daysAgo(9), deletedAt: daysAgo(1) }),
    };

    await paymentReleaseService.releaseDue();

    const due = await orderOf(ids.due);
    expect(due).toMatchObject({ status: 'COMPLETED', releaseFailedAt: null });
    expect(due.platformFee?.toFixed(2)).toBe('0.54');
    expect(due.stripeTransferId).toMatch(/^tr_fake_/);
    expect(await orderOf(ids.failed)).toMatchObject({ status: 'COMPLETED', releaseFailedAt: null });
    expect(await orderOf(ids.onTime)).toMatchObject({
      status: 'DELIVERED',
      stripeTransferId: null,
    });
    expect(await orderOf(ids.reported)).toMatchObject({
      status: 'DELIVERED',
      stripeTransferId: null,
    });
    expect(await orderOf(ids.deleted)).toMatchObject({
      status: 'DELIVERED',
      stripeTransferId: null,
    });
  });
});
