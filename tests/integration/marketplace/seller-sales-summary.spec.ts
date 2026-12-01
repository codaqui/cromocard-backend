import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import type { OrderStatus } from '@/generated/prisma/enums';
import { prisma } from '@/lib/prisma';

import { MarketplaceFixtures, type TestUser } from './marketplace-fixtures';

const fixtures = new MarketplaceFixtures(`vendas-${crypto.randomUUID().slice(0, 8)}`);
const app = createApp();
const HOUR_IN_MS = 60 * 60 * 1000;
const users = {} as Record<'seller' | 'other' | 'empty' | 'customer' | 'admin' | 'buyer', TestUser>;
let buyerAddress = '';

interface Summary {
  sales: { revenue: string; count: number; units: number; variationPercent: number | null };
  payouts: { released: string; pending: string };
  highlights: { today: { revenue: string; units: number } };
  hasSalesEver: boolean;
}

interface Sale {
  amount: string;
  status: OrderStatus;
  hoursAgo?: number;
  released?: boolean;
  seller?: TestUser;
}

async function sell({
  amount,
  status,
  hoursAgo = 0,
  released = false,
  seller = users.seller,
}: Sale) {
  const listingId = await fixtures.createListing(seller, { price: amount });
  const paidAt =
    status === 'AWAITING_PAYMENT' ? null : new Date(Date.now() - hoursAgo * HOUR_IN_MS);
  await prisma.order.create({
    data: {
      listingId,
      buyerId: users.buyer.id,
      sellerId: seller.id,
      shippingAddressId: buyerAddress,
      itemsAmount: amount,
      shippingAmount: '20.00',
      totalAmount: amount,
      shippingMethod: 'Correios PAC',
      status,
      paidAt,
      releasedAt: released ? paidAt : null,
    },
  });
}

const getSummary = (query: Record<string, string> = {}, user: TestUser | null = users.seller) => {
  const req = request(app).get('/api/v1/me/sales-summary').query(query);
  return user ? req.set('Authorization', `Bearer ${user.token}`) : req;
};

async function summaryOf(query: Record<string, string> = {}) {
  const res = await getSummary(query);
  expect(res.status).toBe(200);
  return (res.body as { data: Summary }).data;
}

beforeAll(async () => {
  await fixtures.setup();
  users.seller = await fixtures.createUser('vendedor', 'SELLER');
  users.other = await fixtures.createUser('outro', 'SELLER');
  users.empty = await fixtures.createUser('sem-vendas', 'SELLER');
  users.customer = await fixtures.createUser('cliente');
  users.admin = await fixtures.createUser('admin', 'ADMIN');
  users.buyer = await fixtures.createUser('comprador');
  buyerAddress = await fixtures.createAddress(users.buyer);
  await sell({ amount: '100.00', status: 'COMPLETED', released: true });
  await sell({ amount: '200.00', status: 'PAID' });
  await sell({ amount: '300.00', status: 'SHIPPED' });
  await sell({ amount: '900.00', status: 'CANCELED' });
  await sell({ amount: '700.00', status: 'CANCELED', released: true });
  await sell({ amount: '900.00', status: 'AWAITING_PAYMENT' });
  await sell({ amount: '900.00', status: 'PAID', seller: users.other });
  await sell({ amount: '500.00', status: 'COMPLETED', hoursAgo: 24 * 400, released: true });
});

afterAll(() => fixtures.cleanup());

describe('GET /api/v1/me/sales-summary', () => {
  it('CA1, CA2: soma as vendas pagas do vendedor, sem canceladas, aguardando ou de outro vendedor', async () => {
    const { sales, hasSalesEver } = await summaryOf({ period: 'today' });

    expect(sales).toMatchObject({ revenue: '600.00', count: 3, units: 3 });
    expect(hasSalesEver).toBe(true);
  });

  it('CA12: mostra o liberado no período e o valor pago ainda a liberar', async () => {
    const { payouts } = await summaryOf({ period: 'today' });

    expect(payouts).toEqual({ released: '100.00', pending: '500.00' });
  });

  it('CA11: o período muda o recorte; a venda de mais de um ano fica fora de "1 Ano"', async () => {
    const lastYear = await summaryOf({ period: '1y' });
    const today = await summaryOf({ period: 'today' });

    expect(lastYear.sales.revenue).toBe('600.00');
    expect(today.highlights.today.revenue).toBe('600.00');
  });

  it('R8: o intervalo personalizado traz só as vendas dele', async () => {
    const from = new Date(Date.now() - 24 * 401 * HOUR_IN_MS).toISOString();
    const to = new Date(Date.now() - 24 * 399 * HOUR_IN_MS).toISOString();

    expect((await summaryOf({ from, to })).sales).toMatchObject({ revenue: '500.00', count: 1 });
  });

  it('CA3, CA14: vendedor sem pedidos vê tudo zerado e que nunca vendeu', async () => {
    const res = await getSummary({}, users.empty);
    const summary = (res.body as { data: Summary }).data;

    expect(summary.sales).toEqual({ revenue: '0.00', count: 0, units: 0, variationPercent: null });
    expect(summary.payouts).toEqual({ released: '0.00', pending: '0.00' });
    expect(summary.hasSalesEver).toBe(false);
  });

  it('CA5: sem login responde 401; cliente e administrador, 403', async () => {
    expect((await getSummary({}, null)).status).toBe(401);
    expect((await getSummary({}, users.customer)).status).toBe(403);
    expect((await getSummary({}, users.admin)).status).toBe(403);
  });

  it('período inválido responde 400', async () => {
    const res = await getSummary({ period: '30d' });

    expect(res.status).toBe(400);
  });
});
