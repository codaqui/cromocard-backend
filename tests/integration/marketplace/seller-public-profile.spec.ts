import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import { prisma } from '@/lib/prisma';

import { MarketplaceFixtures, type TestUser } from './marketplace-fixtures';

const app = createApp();
const marker = `perfil-${crypto.randomUUID().slice(0, 8)}`;
const fixtures = new MarketplaceFixtures(marker);
let seller: TestUser;
let customer: TestUser;
let suspended: TestUser;
let blocked: TestUser;
let deleted: TestUser;
const listingIds = {} as Record<'active' | 'paused', string>;

async function completeOrder(status: 'COMPLETED' | 'PAID') {
  const buyer = await fixtures.createUser(`comprador-${status}`);
  const listingId = await fixtures.createListing(seller, { status: 'PAUSED' });
  await prisma.order.create({
    data: {
      listingId,
      buyerId: buyer.id,
      sellerId: seller.id,
      shippingAddressId: await fixtures.createAddress(buyer),
      quantity: 1,
      itemsAmount: '120.00',
      totalAmount: '120.00',
      shippingMethod: 'PAC',
      status,
    },
  });
}

beforeAll(async () => {
  await fixtures.setup();
  seller = await fixtures.createUser('vendedor', 'SELLER', {
    cpf: '52998224725',
    stripeAccountStatus: 'READY',
  });
  await fixtures.createAddress(seller);
  customer = await fixtures.createUser('cliente');
  suspended = await fixtures.createUser('suspenso', 'SELLER', { status: 'SUSPENDED' });
  blocked = await fixtures.createUser('bloqueado', 'SELLER', { status: 'BLOCKED' });
  deleted = await fixtures.createUser('excluido', 'SELLER', { deletedAt: new Date() });
  listingIds.active = await fixtures.createListing(seller);
  listingIds.paused = await fixtures.createListing(seller, { status: 'PAUSED' });
  await completeOrder('COMPLETED');
  await completeOrder('PAID');
});

afterAll(() => fixtures.cleanup());

interface ProfileBody {
  data: Record<string, unknown>;
}

interface ListingsBody {
  data: { id: string }[];
  meta: { total: number };
}

const profileOf = (userId: string) => request(app).get(`/api/v1/profiles/${userId}`);
const dataOf = (body: unknown) => (body as ProfileBody).data;

describe('GET /api/v1/profiles/:userId (PostgreSQL real)', () => {
  it('CA4: responde sem token com nome de usuário, cidade e UF, selos e os totais', async () => {
    const res = await profileOf(seller.id);

    expect(res.status).toBe(200);
    expect(dataOf(res.body)).toMatchObject({
      id: seller.id,
      username: `${marker}_vendedor`,
      location: { city: 'São Paulo', state: 'SP' },
      isSeller: true,
      payoutVerified: true,
      completedSales: 1,
      activeListings: 1,
    });
  });

  it('CA6: não traz nome completo, e-mail, CPF nem endereço', async () => {
    const res = await profileOf(seller.id);
    const body = JSON.stringify(res.body);

    expect(res.status).toBe(200);
    expect(Object.keys(dataOf(res.body)).sort()).toEqual([
      'activeListings',
      'completedSales',
      'id',
      'isSeller',
      'location',
      'memberSince',
      'payoutVerified',
      'username',
    ]);
    expect(dataOf(res.body).location).toEqual({ city: 'São Paulo', state: 'SP' });
    expect(body).not.toContain(fixtures.emailOf('vendedor'));
    expect(body).not.toContain('52998224725');
    expect(body).not.toContain('Avenida Paulista');
    expect(body).not.toContain(`${marker} vendedor`);
  });

  it('L10: o cliente aparece sem selos e sem vendas', async () => {
    const res = await profileOf(customer.id);

    expect(res.status).toBe(200);
    expect(dataOf(res.body)).toMatchObject({
      isSeller: false,
      payoutVerified: false,
      completedSales: 0,
      activeListings: 0,
      location: null,
    });
  });

  it('L10: suspenso, bloqueado, excluído e inexistente respondem 404 PROFILE_NOT_FOUND', async () => {
    const responses = await Promise.all(
      [suspended.id, blocked.id, deleted.id, crypto.randomUUID()].map((id) => profileOf(id)),
    );

    expect(responses.map(({ status }) => status)).toEqual([404, 404, 404, 404]);
    expect(responses[0]?.body).toMatchObject({ error: 'PROFILE_NOT_FOUND' });
  });

  it('R1: userId que não é uuid responde 400', async () => {
    const res = await profileOf('nao-e-uuid');

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: 'VALIDATION_ERROR' });
  });
});

describe('GET /api/v1/listings?sellerId (PostgreSQL real)', () => {
  it('CA5: lista só os anúncios ativos do vendedor', async () => {
    const res = await request(app).get(`/api/v1/listings?sellerId=${seller.id}&pageSize=100`);
    const body = res.body as ListingsBody;
    const ids = body.data.map(({ id }) => id);

    expect(res.status).toBe(200);
    expect(ids).toEqual([listingIds.active]);
    expect(body.meta).toMatchObject({ total: 1 });
  });

  it('R8: sellerId que não é uuid responde 400', async () => {
    const res = await request(app).get('/api/v1/listings?sellerId=abc');

    expect(res.status).toBe(400);
  });
});
