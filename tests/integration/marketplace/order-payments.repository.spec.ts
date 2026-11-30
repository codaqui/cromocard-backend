import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import { PrismaOrderPaymentsRepository } from '@/domains/marketplace/orders/order-payments.repository';
import { prisma } from '@/lib/prisma';

import { MarketplaceFixtures } from './marketplace-fixtures';

const app = createApp();
const repository = new PrismaOrderPaymentsRepository(prisma);
const fixtures = new MarketplaceFixtures(`pagamentos-${crypto.randomUUID().slice(0, 8)}`);
let orderId: string;
let sessionId: string;

beforeAll(async () => {
  await fixtures.setup();
  const seller = await fixtures.createUser('tiago', 'SELLER');
  const buyer = await fixtures.createUser('ana', 'CUSTOMER', { cpf: '78912345664' });
  await fixtures.createAddress(seller, { zipCode: '04538-132' });
  const addressId = await fixtures.createAddress(buyer, { zipCode: '01310-200' });
  const listingId = await fixtures.createListing(seller);
  const res = await request(app)
    .post('/api/v1/orders')
    .set('Authorization', `Bearer ${buyer.token}`)
    .send({ listingId, addressId, shippingServiceId: '2' });
  orderId = (res.body as { data: { order: { id: string } } }).data.order.id;
  const payment = await prisma.payment.findUniqueOrThrow({ where: { orderId } });
  sessionId = payment.gatewayReference ?? '';
});

afterAll(() => fixtures.cleanup());

describe('PrismaOrderPaymentsRepository', () => {
  it('CA3: acha o pedido pela sessão e a sessão pelo pedido', async () => {
    expect(await repository.findOrderIdBySession(sessionId)).toBe(orderId);
    expect(await repository.findSessionId(orderId)).toBe(sessionId);
  });

  it('CA4: sessão desconhecida e pedido sem pagamento não acham nada', async () => {
    expect(await repository.findOrderIdBySession('cs_fake_desconhecida')).toBeNull();
    expect(await repository.findSessionId(crypto.randomUUID())).toBeNull();
  });

  it('CA28: só há aviso de venda depois que o pedido foi pago', async () => {
    expect(await repository.findSaleNotice(orderId)).toBeNull();
    expect(await repository.findSaleNotice(crypto.randomUUID())).toBeNull();
  });
});
