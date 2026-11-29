import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import type { ListingStatus } from '@/generated/prisma/enums';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

interface SellerListingBody {
  id: string;
  status: string;
  soldOut: boolean;
  price: string;
  availableQuantity: number;
  card: { name: string; album: { title: string } | null };
  condition: { name: string } | null;
}

interface PageBody {
  data: SellerListingBody[];
  meta: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
    counts: { active: number; paused: number; soldOut: number; activeThisWeek: number };
  };
}

interface ListingSeed {
  card: string;
  price?: string;
  quantity?: number;
  status?: ListingStatus;
  daysAgo?: number;
  deleted?: boolean;
}

const RUN_ID = crypto.randomUUID().slice(0, 8);
const DAY_IN_MS = 24 * 60 * 60 * 1000;
const created = { users: [] as string[], cards: [] as string[], album: '' };
const cards = { charizard: '', messi: '', mewtwo: '', suicune: '', pikachu: '' };
const sellers = { main: '', other: '' };
const tokens = { main: '', other: '', empty: '', customer: '' };
const conditions = { mint: '' };

const app = () => createApp();

async function createUser(key: string, role: 'SELLER' | 'CUSTOMER') {
  const user = await prisma.user.create({
    data: { name: `Lista ${key} ${RUN_ID}`, email: `lista-${RUN_ID}-${key}@cromocard.dev`, role },
  });
  created.users.push(user.id);
  return { id: user.id, token: signAccessToken({ id: user.id, role }) };
}

async function createCard(name: string, albumId?: string) {
  const card = await prisma.card.create({ data: { name: `${name} ${RUN_ID}`, albumId } });
  created.cards.push(card.id);
  return card.id;
}

function createListing(sellerId: string, seed: ListingSeed) {
  return prisma.listing.create({
    data: {
      sellerId,
      cardId: seed.card,
      conditionId: conditions.mint,
      price: seed.price ?? '100.00',
      availableQuantity: seed.quantity ?? 1,
      status: seed.status ?? 'ACTIVE',
      createdAt: new Date(Date.now() - (seed.daysAgo ?? 1) * DAY_IN_MS),
      deletedAt: seed.deleted ? new Date() : null,
    },
  });
}

const getListings = (query: Record<string, string> = {}, token: string | null = tokens.main) => {
  const req = request(app()).get('/api/v1/me/listings').query(query);
  return token ? req.set('Authorization', `Bearer ${token}`) : req;
};

async function listOf(query: Record<string, string> = {}) {
  const res = await getListings(query);
  expect(res.status).toBe(200);
  return res.body as PageBody;
}

const namesOf = (body: PageBody) =>
  body.data.map(({ card }) => card.name.replace(` ${RUN_ID}`, ''));

async function seedListings() {
  await createListing(sellers.main, { card: cards.charizard, price: '1850.00', daysAgo: 3 });
  await createListing(sellers.main, { card: cards.messi, price: '720.00', daysAgo: 10 });
  await createListing(sellers.main, { card: cards.pikachu, price: '40.00', daysAgo: 20 });
  await createListing(sellers.main, { card: cards.mewtwo, quantity: 0, daysAgo: 2 });
  await createListing(sellers.main, { card: cards.suicune, status: 'PAUSED' });
  await createListing(sellers.main, { card: cards.suicune, deleted: true });
  await createListing(sellers.main, { card: cards.mewtwo, status: 'CLOSED' });
  await createListing(sellers.other, { card: cards.charizard, daysAgo: 1 });
}

beforeAll(async () => {
  const main = await createUser('vendedor', 'SELLER');
  const other = await createUser('outro', 'SELLER');
  sellers.main = main.id;
  sellers.other = other.id;
  tokens.main = main.token;
  tokens.other = other.token;
  tokens.empty = (await createUser('sem-anuncios', 'SELLER')).token;
  tokens.customer = (await createUser('cliente', 'CUSTOMER')).token;
  const album = await prisma.album.create({ data: { title: `Destinos Brilhantes ${RUN_ID}` } });
  created.album = album.id;
  cards.charizard = await createCard('Charizard VMAX', album.id);
  cards.messi = await createCard('Lionel Messi');
  cards.pikachu = await createCard('Pikachu');
  cards.mewtwo = await createCard('Mewtwo');
  cards.suicune = await createCard('Suicune');
  conditions.mint = (await prisma.cardCondition.findUniqueOrThrow({ where: { name: 'Mint' } })).id;
  await seedListings();
});

afterAll(async () => {
  await prisma.listing.deleteMany({ where: { sellerId: { in: created.users } } });
  await prisma.card.deleteMany({ where: { id: { in: created.cards } } });
  await prisma.album.deleteMany({ where: { id: created.album } });
  await prisma.user.deleteMany({ where: { id: { in: created.users } } });
});

describe('GET /api/v1/me/listings', () => {
  it('CA1: a aba Ativos traz só os ativos com estoque, do mais recente para o mais antigo', async () => {
    const body = await listOf({ status: 'ACTIVE' });

    expect(namesOf(body)).toEqual(['Charizard VMAX', 'Lionel Messi', 'Pikachu']);
    expect(body.data[0]).toMatchObject({
      status: 'ACTIVE',
      soldOut: false,
      price: '1850.00',
      card: { album: { title: `Destinos Brilhantes ${RUN_ID}` } },
      condition: { name: 'Mint' },
    });
  });

  it('CA2: anúncios de outro vendedor não aparecem nem entram nas contagens', async () => {
    const body = await listOf();

    expect(body.data).toHaveLength(5);
    expect(body.meta.counts.active).toBe(3);
  });

  it('CA3: vendedor sem anúncios recebe a lista vazia', async () => {
    const res = await getListings({ status: 'ACTIVE' }, tokens.empty);

    expect(res.status).toBe(200);
    expect((res.body as PageBody).data).toEqual([]);
    expect((res.body as PageBody).meta.counts).toEqual({
      active: 0,
      paused: 0,
      soldOut: 0,
      activeThisWeek: 0,
    });
  });

  it('CA4: recusa sem token com 401 e cliente que não é vendedor com 403', async () => {
    expect((await getListings({}, null)).status).toBe(401);
    expect((await getListings({}, tokens.customer)).status).toBe(403);
  });

  it('CA8: devolve as contagens de cada aba e os ativos criados nos últimos 7 dias', async () => {
    const body = await listOf({ status: 'ACTIVE' });

    expect(body.meta).toMatchObject({ page: 1, pageSize: 20, total: 3, totalPages: 1 });
    expect(body.meta.counts).toEqual({ active: 3, paused: 1, soldOut: 1, activeThisWeek: 1 });
  });

  it('CA8: as abas Esgotados e Pausados trazem só os seus anúncios', async () => {
    const soldOut = await listOf({ status: 'SOLD_OUT' });
    const paused = await listOf({ status: 'PAUSED' });

    expect(namesOf(soldOut)).toEqual(['Mewtwo']);
    expect(soldOut.data[0]).toMatchObject({ soldOut: true, availableQuantity: 0 });
    expect(namesOf(paused)).toEqual(['Suicune']);
  });

  it('CA9: busca pelo nome da carta ou pelo título do álbum, sem diferenciar maiúsculas', async () => {
    expect(namesOf(await listOf({ status: 'ACTIVE', q: 'chari' }))).toEqual(['Charizard VMAX']);
    expect(namesOf(await listOf({ q: 'DESTINOS' }))).toEqual(['Charizard VMAX']);
  });

  it('CA10: ordena pelo menor e pelo maior preço', async () => {
    expect(namesOf(await listOf({ status: 'ACTIVE', sort: 'price' }))).toEqual([
      'Pikachu',
      'Lionel Messi',
      'Charizard VMAX',
    ]);
    expect(namesOf(await listOf({ status: 'ACTIVE', sort: '-price' }))[0]).toBe('Charizard VMAX');
  });

  it('recusa aba, ordenação e paginação inválidas com 400', async () => {
    const invalidQueries: Record<string, string>[] = [
      { status: 'CLOSED' },
      { sort: 'name' },
      { page: '0' },
    ];
    for (const query of invalidQueries) {
      const res = await getListings(query);
      expect(res.status).toBe(400);
      expect((res.body as { error: string }).error).toBe('VALIDATION_ERROR');
    }
  });
});
