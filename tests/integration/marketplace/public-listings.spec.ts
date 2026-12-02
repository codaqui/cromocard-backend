import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import { prisma } from '@/lib/prisma';
import { DAY_IN_MS } from '@/shared/utils/time-zone';

import { MarketplaceFixtures, type TestUser } from './marketplace-fixtures';

const app = createApp();
const marker = `home-${crypto.randomUUID().slice(0, 8)}`;
const fixtures = new MarketplaceFixtures(marker);
const ids = {} as Record<
  'older' | 'newest' | 'paused' | 'soldOut' | 'suspended' | 'deleted',
  string
>;
const cards = {} as Record<'hot' | 'stale', string>;
const categoryIds: string[] = [];
let seller: TestUser;
let buyer: TestUser;
let buyerAddress: string;

interface PublicListing {
  id: string;
  price: string;
  imageUrl: string;
  card: { name: string };
  category: { name: string } | null;
  album: { title: string } | null;
  seller: { username: string };
}

interface MostWanted {
  card: { id: string };
  category: { name: string } | null;
  salesCount: number;
  fromPrice: string | null;
}

const daysAgo = (days: number) => new Date(Date.now() - days * DAY_IN_MS);

async function createCategoryTree() {
  const root = await prisma.category.create({ data: { name: `${marker} Pokémon` } });
  const child = await prisma.category.create({
    data: { name: `${marker} Sub`, parentCategoryId: root.id },
  });
  categoryIds.push(child.id, root.id);
  return child.id;
}

async function createCard(name: string, categoryId: string) {
  const card = await prisma.card.create({ data: { name: `${marker} ${name}`, categoryId } });
  return card.id;
}

async function sell(cardId: string, quantity: number, releasedAt: Date) {
  const listingId = await fixtures.createListing(seller, { cardId, price: '120.00' });
  await prisma.order.create({
    data: {
      listingId,
      buyerId: buyer.id,
      sellerId: seller.id,
      shippingAddressId: buyerAddress,
      quantity,
      itemsAmount: '120.00',
      totalAmount: '120.00',
      shippingMethod: 'PAC',
      status: 'COMPLETED',
      releasedAt,
    },
  });
  return listingId;
}

beforeAll(async () => {
  await fixtures.setup();
  seller = await fixtures.createUser('vendedor', 'SELLER');
  buyer = await fixtures.createUser('comprador');
  buyerAddress = await fixtures.createAddress(buyer);
  const suspended = await fixtures.createUser('suspenso', 'SELLER', { status: 'SUSPENDED' });
  const categoryId = await createCategoryTree();
  cards.hot = await createCard('Charizard', categoryId);
  cards.stale = await createCard('Antiga', categoryId);
  await sell(cards.hot, 900, daysAgo(2));
  await sell(cards.stale, 10_000, daysAgo(40));
  await fixtures.createListing(seller, { cardId: cards.hot, price: '95.00' });
  Object.assign(ids, {
    older: await fixtures.createListing(seller, { createdAt: daysAgo(1) }),
    paused: await fixtures.createListing(seller, { status: 'PAUSED' }),
    soldOut: await fixtures.createListing(seller, { availableQuantity: 0 }),
    suspended: await fixtures.createListing(suspended),
    deleted: await fixtures.createListing(seller, { deletedAt: new Date() }),
    newest: await fixtures.createListing(seller, { createdAt: new Date(Date.now() + 60_000) }),
  });
});

afterAll(async () => {
  await fixtures.cleanup();
  await prisma.card.deleteMany({ where: { id: { in: Object.values(cards) } } });
  for (const id of categoryIds) await prisma.category.delete({ where: { id } });
});

describe('GET /api/v1/listings', () => {
  it('CA2: responde sem token, do anúncio mais novo para o mais antigo, com o meta', async () => {
    const res = await request(app).get('/api/v1/listings?pageSize=100');
    const items = (res.body as { data: PublicListing[] }).data;
    const position = (id: string) => items.findIndex((item) => item.id === id);

    expect(res.status).toBe(200);
    expect(items[0]?.id).toBe(ids.newest);
    expect(position(ids.older)).toBeGreaterThan(0);
    expect(res.body).toMatchObject({ meta: { page: 1, pageSize: 100 } });
  });

  it('R6: deixa de fora o pausado, o esgotado e o de vendedor suspenso', async () => {
    const res = await request(app).get('/api/v1/listings?pageSize=100');
    const listed = new Set((res.body as { data: PublicListing[] }).data.map(({ id }) => id));

    expect([ids.paused, ids.soldOut, ids.suspended].some((id) => listed.has(id))).toBe(false);
  });

  it('CA10: deixa de fora o anúncio pausado e o excluído', async () => {
    const res = await request(app).get('/api/v1/listings?pageSize=100');
    const listed = new Set((res.body as { data: PublicListing[] }).data.map(({ id }) => id));

    expect([listed.has(ids.paused), listed.has(ids.deleted)]).toEqual([false, false]);
  });

  it('R6: traz a imagem, o vendedor e o preço decimal do anúncio', async () => {
    const res = await request(app).get('/api/v1/listings?pageSize=1');

    expect((res.body as { data: PublicListing[] }).data[0]).toMatchObject({
      price: '1750.00',
      imageUrl: 'https://cdn/messi.png',
      album: null,
      seller: { username: `${marker}_vendedor` },
    });
  });

  it('valida a página e a ordenação', async () => {
    const res = await request(app).get('/api/v1/listings?sort=price&pageSize=0');

    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe('VALIDATION_ERROR');
  });
});

const listingsOf = async (query: Record<string, string>) => {
  const res = await request(app)
    .get('/api/v1/listings')
    .query({ q: marker, pageSize: '100', ...query });
  return { status: res.status, items: (res.body as { data: PublicListing[] }).data };
};

const pricesOf = (items: PublicListing[]) => items.map(({ price }) => Number(price));

describe('GET /api/v1/listings com filtros (CCD078)', () => {
  it('CA14: busca por trecho do nome da carta, sem diferenciar maiúsculas', async () => {
    const { items } = await listingsOf({ q: `${marker} chari`.toUpperCase() });

    expect(items.length).toBe(2);
    expect(items.every(({ card }) => card.name === `${marker} Charizard`)).toBe(true);
  });

  it('CA3: a categoria raiz traz os anúncios das subcategorias', async () => {
    const { items } = await listingsOf({ categoryId: categoryIds[1] ?? '' });

    expect(items.map(({ category }) => category?.name)).toEqual(
      Array(items.length).fill(`${marker} Pokémon`),
    );
    expect(items.length).toBe(3);
  });

  it('CA4: filtra pela condição', async () => {
    const older = await prisma.listing.findUniqueOrThrow({ where: { id: ids.older } });

    const mine = await listingsOf({ conditionId: older.conditionId ?? '' });
    const other = await listingsOf({ conditionId: crypto.randomUUID() });

    expect(mine.items.map(({ id }) => id)).toContain(ids.older);
    expect(other.items).toEqual([]);
  });

  it('CA5: a faixa de preço é inclusiva nas duas pontas', async () => {
    const { items } = await listingsOf({ minPrice: '95', maxPrice: '120' });

    expect(pricesOf(items).sort((a, b) => a - b)).toEqual([95, 120, 120]);
  });

  it('CA16: ordena por menor e por maior preço', async () => {
    const cheapest = await listingsOf({ sort: 'price' });
    const priciest = await listingsOf({ sort: '-price' });

    expect(pricesOf(cheapest.items)).toEqual([...pricesOf(cheapest.items)].sort((a, b) => a - b));
    expect(pricesOf(priciest.items)).toEqual([...pricesOf(cheapest.items)].reverse());
  });

  it('CA5: recusa preço mínimo maior que o máximo', async () => {
    const { status } = await listingsOf({ minPrice: '2000', maxPrice: '100' });

    expect(status).toBe(400);
  });
});

describe('GET /api/v1/listings/most-wanted', () => {
  it('CA2, CA1: responde sem token com a carta mais vendida, a categoria raiz e o menor preço', async () => {
    const res = await request(app).get('/api/v1/listings/most-wanted');
    const [first] = (res.body as { data: MostWanted[] }).data;

    expect(res.status).toBe(200);
    expect(first).toEqual({
      card: { id: cards.hot, name: `${marker} Charizard`, imageUrl: null },
      category: { id: categoryIds[1], name: `${marker} Pokémon` },
      salesCount: 900,
      fromPrice: '95.00',
    });
  });

  it('L7: a categoria raiz excluída não aparece no cartão', async () => {
    await prisma.category.update({
      where: { id: categoryIds[1] },
      data: { deletedAt: new Date() },
    });
    try {
      const res = await request(app).get('/api/v1/listings/most-wanted');
      const hot = (res.body as { data: MostWanted[] }).data.find(
        ({ card }) => card.id === cards.hot,
      );
      expect(hot?.category).toBeNull();
    } finally {
      await prisma.category.update({ where: { id: categoryIds[1] }, data: { deletedAt: null } });
    }
  });

  it('CA3: a venda concluída há 40 dias não conta', async () => {
    const res = await request(app).get('/api/v1/listings/most-wanted');
    const listed = (res.body as { data: MostWanted[] }).data.map(({ card }) => card.id);

    expect(listed).not.toContain(cards.stale);
    expect(listed.length).toBeLessThanOrEqual(4);
  });
});
