import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import type { OrderStatus } from '@/generated/prisma/enums';
import { prisma } from '@/lib/prisma';

import { MarketplaceFixtures, type TestUser } from './marketplace-fixtures';

const RUN = crypto.randomUUID().slice(0, 8);
const fixtures = new MarketplaceFixtures(`top-${RUN}`);
const app = createApp();
const DAY_IN_MS = 24 * 60 * 60 * 1000;
const users = {} as Record<
  'seller' | 'other' | 'empty' | 'customer' | 'admin' | 'buyer' | 'wide',
  TestUser
>;
const conditions = { mint: '', nearMint: '' };
const cardIds: string[] = [];
let buyerAddress = '';

interface TopCardBody {
  position: number;
  unitsSold: number;
  averagePrice: string;
  revenue: string;
  card: { name: string };
  condition: { name: string } | null;
}

interface TopCardsBody {
  data: TopCardBody[];
  meta: { limit: number; sort: string; hasSalesEver: boolean };
}

interface Sale {
  card: string;
  units: number;
  unitPrice: string;
  status?: OrderStatus;
  daysAgo?: number;
  condition?: string;
  seller?: TestUser;
}

const getTopCards = (query: Record<string, string> = {}, user: TestUser | null = users.seller) => {
  const req = request(app).get('/api/v1/me/top-cards').query(query);
  return user ? req.set('Authorization', `Bearer ${user.token}`) : req;
};

async function topCardsOf(query: Record<string, string> = {}, user: TestUser = users.seller) {
  const res = await getTopCards(query, user);
  expect(res.status).toBe(200);
  return res.body as TopCardsBody;
}

const namesOf = (body: TopCardsBody) =>
  body.data.map(({ card }) => card.name.replace(` ${RUN}`, ''));

async function createCard(name: string) {
  const card = await prisma.card.create({ data: { name: `${name} ${RUN}` } });
  cardIds.push(card.id);
  return card.id;
}

async function sell({ card, units, unitPrice, status = 'PAID', daysAgo = 0, ...sale }: Sale) {
  const seller = sale.seller ?? users.seller;
  const listingId = await fixtures.createListing(seller, {
    cardId: card,
    conditionId: sale.condition ?? conditions.mint,
    price: unitPrice,
  });
  const itemsAmount = (Number(unitPrice) * units).toFixed(2);
  await prisma.order.create({
    data: {
      listingId,
      buyerId: users.buyer.id,
      sellerId: seller.id,
      shippingAddressId: buyerAddress,
      quantity: units,
      itemsAmount,
      shippingAmount: '20.00',
      totalAmount: itemsAmount,
      shippingMethod: 'Correios PAC',
      status,
      paidAt: status === 'AWAITING_PAYMENT' ? null : new Date(Date.now() - daysAgo * DAY_IN_MS),
    },
  });
}

async function seedSales() {
  const [charizard = '', messi = '', suicune = '', mewtwo = ''] = await Promise.all(
    ['Charizard', 'Messi', 'Suicune', 'Mewtwo'].map(createCard),
  );
  await sell({ card: charizard, units: 7, unitPrice: '800.00' });
  await sell({ card: charizard, units: 1, unitPrice: '800.00', condition: conditions.nearMint });
  await sell({ card: messi, units: 6, unitPrice: '700.00', status: 'COMPLETED' });
  await sell({ card: suicune, units: 15, unitPrice: '240.00', status: 'SHIPPED' });
  await sell({ card: mewtwo, units: 30, unitPrice: '100.00', daysAgo: 60 });
  await sell({ card: messi, units: 50, unitPrice: '700.00', status: 'CANCELED' });
  await sell({ card: messi, units: 50, unitPrice: '700.00', status: 'AWAITING_PAYMENT' });
  await sell({ card: messi, units: 90, unitPrice: '700.00', seller: users.other });
}

async function seedSevenCardSales() {
  const seller = users.wide;
  const [lugia = '', hoOh = '', ...others] = await Promise.all(
    ['Lugia', 'Ho-Oh', 'Raikou', 'Entei', 'Celebi', 'Latias', 'Latios'].map(createCard),
  );
  await sell({ card: lugia, units: 3, unitPrice: '1000.00', seller });
  await sell({
    card: lugia,
    units: 1,
    unitPrice: '1000.00',
    condition: conditions.nearMint,
    seller,
  });
  await sell({ card: hoOh, units: 1, unitPrice: '600.00', seller });
  await Promise.all(
    others.map((card, index) =>
      sell({ card, units: 1, unitPrice: `${500 - index * 100}.00`, seller }),
    ),
  );
  await prisma.card.update({ where: { id: hoOh }, data: { deletedAt: new Date() } });
}

beforeAll(async () => {
  await fixtures.setup();
  users.seller = await fixtures.createUser('vendedor', 'SELLER');
  users.other = await fixtures.createUser('outro', 'SELLER');
  users.empty = await fixtures.createUser('sem-vendas', 'SELLER');
  users.customer = await fixtures.createUser('cliente');
  users.admin = await fixtures.createUser('admin', 'ADMIN');
  users.buyer = await fixtures.createUser('comprador');
  users.wide = await fixtures.createUser('sete-cartas', 'SELLER');
  buyerAddress = await fixtures.createAddress(users.buyer);
  const byName = (name: string) => prisma.cardCondition.findUniqueOrThrow({ where: { name } });
  conditions.mint = (await byName('Mint')).id;
  conditions.nearMint = (await byName('Near Mint')).id;
  await seedSales();
  await seedSevenCardSales();
});

afterAll(async () => {
  await fixtures.cleanup();
  await prisma.card.deleteMany({ where: { id: { in: cardIds } } });
});

describe('GET /api/v1/me/top-cards', () => {
  it('CA1: ordena pelo faturamento do mês, com unidades, preço médio, faturamento e condição', async () => {
    const body = await topCardsOf();

    expect(namesOf(body)).toEqual(['Charizard', 'Messi', 'Suicune']);
    expect(body.data[0]).toMatchObject({
      position: 1,
      unitsSold: 8,
      averagePrice: '800.00',
      revenue: '6400.00',
      condition: { name: 'Mint' },
    });
    expect(body.meta).toEqual({ limit: 5, sort: 'revenue', hasSalesEver: true });
  });

  it('CA2: vendas de outro vendedor, canceladas e aguardando pagamento ficam fora', async () => {
    const body = await topCardsOf();

    expect(body.data.find(({ card }) => card.name.startsWith('Messi'))).toMatchObject({
      unitsSold: 6,
      revenue: '4200.00',
    });
  });

  it('CA9: "Unidades vendidas" ordena pelas unidades', async () => {
    expect(namesOf(await topCardsOf({ sort: 'units' }))).toEqual(['Suicune', 'Charizard', 'Messi']);
  });

  it('CA3: a venda de 60 dias atrás some com o mês e aparece com 1 ano', async () => {
    expect(namesOf(await topCardsOf({ period: 'month' }))).not.toContain('Mewtwo');
    expect(namesOf(await topCardsOf({ period: '1y', sort: 'units' }))[0]).toBe('Mewtwo');
  });

  it('CA4: sem vendas no período, diz se o vendedor já vendeu', async () => {
    const today = { from: '2000-01-01T00:00:00.000Z', to: '2000-01-02T00:00:00.000Z' };

    expect(await topCardsOf(today)).toEqual({
      data: [],
      meta: { limit: 5, sort: 'revenue', hasSalesEver: true },
    });
    expect((await topCardsOf({}, users.empty)).meta.hasSalesEver).toBe(false);
  });

  it('CA10: mostra só as 5 primeiras, e o selo fica com a condição de mais unidades', async () => {
    const body = await topCardsOf({}, users.wide);

    expect(namesOf(body)).toEqual(['Lugia', 'Ho-Oh', 'Raikou', 'Entei', 'Celebi']);
    expect(body.data[0]).toMatchObject({ unitsSold: 4, condition: { name: 'Mint' } });
  });

  it('a carta removida do catálogo depois da venda continua no ranking, porque a venda aconteceu', async () => {
    const body = await topCardsOf({ sort: 'revenue' }, users.wide);

    expect(body.data[1]).toMatchObject({
      position: 2,
      unitsSold: 1,
      revenue: '600.00',
      card: { name: `Ho-Oh ${RUN}` },
    });
  });

  it('CA5: sem login responde 401; cliente e administrador, 403', async () => {
    expect((await getTopCards({}, null)).status).toBe(401);
    expect((await getTopCards({}, users.customer)).status).toBe(403);
    expect((await getTopCards({}, users.admin)).status).toBe(403);
  });

  it('recusa período ou ordenação inválidos com 400', async () => {
    const res = await getTopCards({ period: '30d' });

    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe('VALIDATION_ERROR');
  });
});
