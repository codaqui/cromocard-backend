import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

const app = createApp();
const FAVORITES = '/api/v1/me/favorites';
const MARKER = `favoritos-${crypto.randomUUID().slice(0, 8)}`;
const UNKNOWN_ID = '0199a000-0000-7000-8000-000000000099';

interface FavoriteCard {
  card: { id: string; name: string; number: string | null; album: { title: string } | null };
  lowestListingPrice: string | null;
}

type CardKey = 'messi' | 'neymar' | 'charizard' | 'draft' | 'deleted';
const ids = {} as Record<CardKey | 'user' | 'other' | 'seller' | 'condition', string>;
const tokens = {} as Record<'user' | 'other', string>;

const dataOf = <T>(res: request.Response) => (res.body as { data: T }).data;
const errorOf = (res: request.Response) => (res.body as { error: string }).error;
const as = (token: string) => ({ Authorization: `Bearer ${token}` });
const favorite = (cardId: string, token = tokens.user) =>
  request(app).put(`${FAVORITES}/cards/${cardId}`).set(as(token));
const unfavorite = (cardId: string, token = tokens.user) =>
  request(app).delete(`${FAVORITES}/cards/${cardId}`).set(as(token));
const list = (query: Record<string, string> = {}, token = tokens.user) =>
  request(app).get(`${FAVORITES}/cards`).set(as(token)).query(query);
const namesOf = (res: request.Response) => dataOf<FavoriteCard[]>(res).map(({ card }) => card.name);
let nextNumber = 10;
const activeRows = (cardId: string) =>
  prisma.favorite.count({ where: { userId: ids.user, cardId, deletedAt: null } });

async function createUser(key: string, role: 'CUSTOMER' | 'SELLER' = 'CUSTOMER') {
  const user = await prisma.user.create({
    data: { name: `Favoritos ${key}`, email: `${MARKER}-${key}@cromocard.dev`, role },
  });
  return user.id;
}

async function createCard(name: string, extra: { status?: 'DRAFT'; deletedAt?: Date } = {}) {
  const album = await prisma.album.findFirst({ where: { title: MARKER } });
  const card = await prisma.card.create({
    data: { name: `${name} ${MARKER}`, number: String(nextNumber++), albumId: album?.id, ...extra },
  });
  return card.id;
}

interface ListingExtra {
  status?: 'ACTIVE' | 'PAUSED';
  availableQuantity?: number;
  sellerId?: string;
}

const listing = (cardId: string, price: string, extra: ListingExtra = {}) =>
  prisma.listing.create({
    data: { cardId, sellerId: ids.seller, conditionId: ids.condition, price, ...extra },
  });

beforeAll(async () => {
  await prisma.album.create({ data: { title: MARKER } });
  const [user, other, seller] = await Promise.all([
    createUser('ana'),
    createUser('bruno'),
    createUser('vendedor', 'SELLER'),
  ]);
  const condition = await prisma.cardCondition.findUniqueOrThrow({ where: { name: 'Mint' } });
  Object.assign(ids, {
    user,
    other,
    seller,
    condition: condition.id,
    messi: await createCard('Lionel Messi'),
    neymar: await createCard('Neymar Jr'),
    charizard: await createCard('Charizárd'),
    draft: await createCard('Rascunho', { status: 'DRAFT' }),
    deleted: await createCard('Excluída', { deletedAt: new Date() }),
  });
  Object.assign(tokens, {
    user: signAccessToken({ id: user, role: 'CUSTOMER' }),
    other: signAccessToken({ id: other, role: 'CUSTOMER' }),
  });
  await listing(ids.messi, '1980.00');
  await listing(ids.messi, '1750.00');
  // Mais baratos, mas fora do menor preço (R12, decisão do PO): pausado, esgotado e de vendedor suspenso.
  await listing(ids.messi, '900.00', { status: 'PAUSED' });
  await listing(ids.messi, '800.00', { availableQuantity: 0 });
  const suspended = await createUser('suspenso', 'SELLER');
  await prisma.user.update({ where: { id: suspended }, data: { status: 'SUSPENDED' } });
  await listing(ids.messi, '700.00', { sellerId: suspended });
});

afterAll(async () => {
  const users = { email: { startsWith: MARKER } };
  await prisma.favorite.deleteMany({ where: { user: users } });
  await prisma.listing.deleteMany({ where: { seller: users } });
  await prisma.card.deleteMany({ where: { name: { endsWith: MARKER } } });
  await prisma.album.deleteMany({ where: { title: MARKER } });
  await prisma.user.deleteMany({ where: users });
});

describe('Favoritar carta (CCD056)', () => {
  it('CA5: sem token, todas as rotas respondem 401', async () => {
    const responses = await Promise.all([
      request(app).put(`${FAVORITES}/cards/${ids.messi}`),
      request(app).get(`${FAVORITES}/cards`),
      request(app).get(`${FAVORITES}/summary`),
    ]);

    expect(responses.map(({ status }) => status)).toEqual([401, 401, 401]);
  });

  it('o administrador recebe 403 em todas as rotas', async () => {
    const admin = as(signAccessToken({ id: ids.user, role: 'ADMIN' }));
    const responses = await Promise.all([
      request(app).get(`${FAVORITES}/summary`).set(admin),
      request(app).get(`${FAVORITES}/cards`).set(admin),
      request(app).get(`${FAVORITES}/cards/${ids.messi}`).set(admin),
      request(app).put(`${FAVORITES}/cards/${ids.messi}`).set(admin),
      request(app).delete(`${FAVORITES}/cards/${ids.messi}`).set(admin),
    ]);

    expect(responses.map(({ status }) => status)).toEqual([403, 403, 403, 403, 403]);
  });

  it('os favoritos ficam sob /me (ADR-011): o caminho antigo /favorites responde 404', async () => {
    const res = await request(app).get('/api/v1/favorites/summary').set(as(tokens.user));

    expect(res.status).toBe(404);
  });

  it('CA1: favorita a carta, grava type CARD só com o card_id e o estado vira favoritado', async () => {
    const res = await favorite(ids.messi);

    expect(res.status).toBe(200);
    expect(dataOf(res)).toEqual({ favorited: true });
    const row = await prisma.favorite.findFirstOrThrow({
      where: { userId: ids.user, cardId: ids.messi },
    });
    expect(row).toMatchObject({ type: 'CARD', albumId: null, groupId: null, deletedAt: null });
    const status = await request(app).get(`${FAVORITES}/cards/${ids.messi}`).set(as(tokens.user));
    expect(dataOf(status)).toEqual({ favorited: true });
  });

  it('CA3: duas chamadas ao mesmo tempo deixam um só favorito ativo', async () => {
    const responses = await Promise.all([favorite(ids.neymar), favorite(ids.neymar)]);

    expect(responses.map((res) => dataOf(res))).toEqual([{ favorited: true }, { favorited: true }]);
    expect(await activeRows(ids.neymar)).toBe(1);
  });

  it('CA2 e CA3: remover preenche o deleted_at e favoritar de novo cria outra linha', async () => {
    await favorite(ids.charizard);

    expect((await unfavorite(ids.charizard)).status).toBe(204);
    expect((await unfavorite(ids.charizard)).status).toBe(204);
    expect(await activeRows(ids.charizard)).toBe(0);
    await favorite(ids.charizard);

    const rows = await prisma.favorite.findMany({
      where: { userId: ids.user, cardId: ids.charizard },
    });
    expect(rows).toHaveLength(2);
    expect(rows.filter(({ deletedAt }) => deletedAt === null)).toHaveLength(1);
  });

  it('CA4: carta em rascunho, excluída ou inexistente responde 404 CARD_NOT_FOUND sem gravar', async () => {
    const responses = await Promise.all(
      [ids.draft, ids.deleted, UNKNOWN_ID].map((id) => favorite(id)),
    );

    expect(responses.map(({ status }) => status)).toEqual([404, 404, 404]);
    expect(responses.map(errorOf)).toEqual(['CARD_NOT_FOUND', 'CARD_NOT_FOUND', 'CARD_NOT_FOUND']);
    expect(
      await prisma.favorite.count({ where: { cardId: { in: [ids.draft, ids.deleted] } } }),
    ).toBe(0);
  });

  it('recusa tipo e identificador inválidos com 400', async () => {
    const [type, id] = await Promise.all([
      request(app).put(`${FAVORITES}/albums/${ids.messi}`).set(as(tokens.user)),
      request(app).put(`${FAVORITES}/cards/abc`).set(as(tokens.user)),
    ]);

    expect([type.status, id.status]).toEqual([400, 400]);
  });

  it('o banco recusa favorito com dois alvos ou com alvo diferente do tipo (ADR-078)', async () => {
    const album = await prisma.album.findFirstOrThrow({ where: { title: MARKER } });
    const twoTargets = prisma.favorite.create({
      data: { userId: ids.other, type: 'CARD', cardId: ids.messi, albumId: album.id },
    });
    const wrongType = prisma.favorite.create({
      data: { userId: ids.other, type: 'ALBUM', cardId: ids.messi },
    });

    await expect(twoTargets).rejects.toThrow();
    await expect(wrongType).rejects.toThrow();
  });

  it('CA6: lista as cartas da mais recente para a mais antiga, com o menor anúncio que dá para comprar', async () => {
    const res = await list();

    expect(res.status).toBe(200);
    expect(namesOf(res)).toEqual([
      `Charizárd ${MARKER}`,
      `Neymar Jr ${MARKER}`,
      `Lionel Messi ${MARKER}`,
    ]);
    const messi = dataOf<FavoriteCard[]>(res)[2];
    expect(messi).toMatchObject({
      lowestListingPrice: '1750.00',
      card: { number: '10', album: { title: MARKER } },
    });
    expect(dataOf<FavoriteCard[]>(res)[1]?.lowestListingPrice).toBeNull();
    expect((res.body as { meta: unknown }).meta).toEqual({
      page: 1,
      pageSize: 20,
      total: 3,
      totalPages: 1,
    });
  });

  it('CA13: a busca ignora maiúsculas e acentos e escapa o curinga', async () => {
    expect(namesOf(await list({ q: 'MESSI' }))).toEqual([`Lionel Messi ${MARKER}`]);
    expect(namesOf(await list({ q: 'charizard' }))).toEqual([`Charizárd ${MARKER}`]);
    expect(namesOf(await list({ q: '%' }))).toEqual([]);
  });

  it('CA12: o resumo conta os favoritos ativos de cartas ainda públicas', async () => {
    await prisma.favorite.create({ data: { userId: ids.user, type: 'CARD', cardId: ids.draft } });

    const res = await request(app).get(`${FAVORITES}/summary`).set(as(tokens.user));

    expect(dataOf(res)).toEqual({ cards: 3, albums: 0, groups: 0, total: 3 });
    expect(namesOf(await list())).toHaveLength(3);
  });

  it('CA14: o cliente sem favoritos recebe a lista vazia e o resumo zerado', async () => {
    const [items, summary] = await Promise.all([
      list({}, tokens.other),
      request(app).get(`${FAVORITES}/summary`).set(as(tokens.other)),
    ]);

    expect(dataOf(items)).toEqual([]);
    expect(dataOf(summary)).toEqual({ cards: 0, albums: 0, groups: 0, total: 0 });
  });
});
