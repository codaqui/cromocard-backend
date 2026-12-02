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

interface FavoriteAlbum {
  album: { id: string; title: string; publisher: string | null; totalCards: number };
  progress: { ownedCards: number; totalCards: number; percentage: number } | null;
}

interface AlbumData {
  publisher: string | null;
  totalCards: number;
  status: 'INACTIVE';
  deletedAt: Date;
}

type CardKey = 'messi' | 'neymar' | 'charizard' | 'draft' | 'deleted';
type AlbumKey = 'copa' | 'pokemon' | 'vintage' | 'inactive' | 'deleted';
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
  await prisma.collectionCard.deleteMany({ where: { collection: { user: users } } });
  await prisma.userAlbum.deleteMany({ where: { collection: { user: users } } });
  await prisma.collection.deleteMany({ where: { user: users } });
  await prisma.card.deleteMany({ where: { name: { endsWith: MARKER } } });
  await prisma.album.deleteMany({ where: { title: { endsWith: MARKER } } });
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
      request(app).put(`${FAVORITES}/stickers/${ids.messi}`).set(as(tokens.user)),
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

describe('Favoritar álbum (CCD055)', () => {
  const albumIds = {} as Record<AlbumKey, string>;
  const collector = {} as { id: string; token: string };
  const newcomer = {} as { id: string; token: string };

  const favoriteAlbum = (albumId: string, token = collector.token) =>
    request(app).put(`${FAVORITES}/albums/${albumId}`).set(as(token));
  const listAlbums = (query: Record<string, string> = {}, token = collector.token) =>
    request(app).get(`${FAVORITES}/albums`).set(as(token)).query(query);
  const titlesOf = (res: request.Response) =>
    dataOf<FavoriteAlbum[]>(res).map(({ album }) => album.title);
  const summaryOf = async (token: string) =>
    dataOf(await request(app).get(`${FAVORITES}/summary`).set(as(token)));

  async function createAlbum(title: string, extra: Partial<AlbumData> = {}) {
    const album = await prisma.album.create({
      data: { title: `${title} ${MARKER}`, publisher: 'Panini', totalCards: 54, ...extra },
    });
    return album.id;
  }

  async function signIn(target: { id: string; token: string }, key: string) {
    const id = await createUser(key);
    Object.assign(target, { id, token: signAccessToken({ id, role: 'CUSTOMER' }) });
  }

  async function addToCollection(albumId: string) {
    const { id: collectionId } = await prisma.collection.create({ data: { userId: collector.id } });
    await prisma.userAlbum.create({ data: { collectionId, albumId } });
    const marks = ['OWNED', 'DUPLICATE', 'MISSING'] as const;
    for (const [index, status] of marks.entries()) {
      const card = await prisma.card.create({
        data: { name: `Copa ${index} ${MARKER}`, number: `C${index}`, albumId },
      });
      await prisma.collectionCard.create({ data: { collectionId, cardId: card.id, status } });
    }
  }

  beforeAll(async () => {
    await Promise.all([signIn(collector, 'carla'), signIn(newcomer, 'diego')]);
    Object.assign(albumIds, {
      copa: await createAlbum('Copa do Mundo 2026'),
      pokemon: await createAlbum('Pokémon Évolutions', { publisher: null, totalCards: 120 }),
      vintage: await createAlbum('Vintage'),
      inactive: await createAlbum('Inativo', { status: 'INACTIVE' }),
      deleted: await createAlbum('Excluído', { deletedAt: new Date() }),
    });
    await addToCollection(albumIds.copa);
  });

  it('CA5: sem token, as rotas de álbum respondem 401', async () => {
    const responses = await Promise.all([
      request(app).put(`${FAVORITES}/albums/${albumIds.copa}`),
      request(app).get(`${FAVORITES}/albums/${albumIds.copa}`),
      request(app).delete(`${FAVORITES}/albums/${albumIds.copa}`),
      request(app).get(`${FAVORITES}/albums`),
    ]);

    expect(responses.map(({ status }) => status)).toEqual([401, 401, 401, 401]);
  });

  it('o administrador recebe 403 FORBIDDEN nas rotas de álbum e nada é gravado', async () => {
    const admin = as(signAccessToken({ id: collector.id, role: 'ADMIN' }));
    const responses = await Promise.all([
      request(app).put(`${FAVORITES}/albums/${albumIds.vintage}`).set(admin),
      request(app).get(`${FAVORITES}/albums/${albumIds.vintage}`).set(admin),
      request(app).delete(`${FAVORITES}/albums/${albumIds.vintage}`).set(admin),
      request(app).get(`${FAVORITES}/albums`).set(admin),
    ]);

    expect(responses.map(({ status }) => status)).toEqual([403, 403, 403, 403]);
    expect(new Set(responses.map(errorOf))).toEqual(new Set(['FORBIDDEN']));
    expect(await prisma.favorite.count({ where: { albumId: albumIds.vintage } })).toBe(0);
  });

  it('CA1: favorita o álbum, grava type ALBUM só com o album_id e o estado vira favoritado', async () => {
    const res = await favoriteAlbum(albumIds.copa);

    expect(res.status).toBe(200);
    expect(dataOf(res)).toEqual({ favorited: true });
    const row = await prisma.favorite.findFirstOrThrow({
      where: { userId: collector.id, albumId: albumIds.copa },
    });
    expect(row).toMatchObject({ type: 'ALBUM', cardId: null, groupId: null, deletedAt: null });
    const status = await request(app)
      .get(`${FAVORITES}/albums/${albumIds.copa}`)
      .set(as(collector.token));
    expect(dataOf(status)).toEqual({ favorited: true });
  });

  it('CA3: duas chamadas ao mesmo tempo deixam um só favorito ativo do álbum', async () => {
    const responses = await Promise.all([
      favoriteAlbum(albumIds.pokemon),
      favoriteAlbum(albumIds.pokemon),
    ]);

    expect(responses.map((res) => dataOf(res))).toEqual([{ favorited: true }, { favorited: true }]);
    const active = await prisma.favorite.count({
      where: { userId: collector.id, albumId: albumIds.pokemon, deletedAt: null },
    });
    expect(active).toBe(1);
  });

  it('CA2: desfavoritar preenche o deleted_at, o estado volta e o álbum sai da lista', async () => {
    await favoriteAlbum(albumIds.vintage);

    const res = await request(app)
      .delete(`${FAVORITES}/albums/${albumIds.vintage}`)
      .set(as(collector.token));

    expect(res.status).toBe(204);
    const status = await request(app)
      .get(`${FAVORITES}/albums/${albumIds.vintage}`)
      .set(as(collector.token));
    expect(dataOf(status)).toEqual({ favorited: false });
    const row = await prisma.favorite.findFirstOrThrow({
      where: { userId: collector.id, albumId: albumIds.vintage },
    });
    expect(row.deletedAt).toBeInstanceOf(Date);
    expect(titlesOf(await listAlbums())).not.toContain(`Vintage ${MARKER}`);
  });

  it('CA4: álbum INACTIVE, excluído ou inexistente responde 404 ALBUM_NOT_FOUND sem gravar', async () => {
    const responses = await Promise.all(
      [albumIds.inactive, albumIds.deleted, UNKNOWN_ID].map((id) => favoriteAlbum(id)),
    );

    expect(responses.map(({ status }) => status)).toEqual([404, 404, 404]);
    expect(responses.map(errorOf)).toEqual([
      'ALBUM_NOT_FOUND',
      'ALBUM_NOT_FOUND',
      'ALBUM_NOT_FOUND',
    ]);
    const saved = await prisma.favorite.count({
      where: { albumId: { in: [albumIds.inactive, albumIds.deleted] } },
    });
    expect(saved).toBe(0);
  });

  it('CA6: lista os álbuns do mais recente ao mais antigo, com o progresso só do álbum da coleção', async () => {
    const res = await listAlbums();

    expect(res.status).toBe(200);
    const [pokemon, copa] = dataOf<FavoriteAlbum[]>(res);
    const row = await prisma.favorite.findFirstOrThrow({
      where: { userId: collector.id, albumId: albumIds.copa, deletedAt: null },
    });
    expect(titlesOf(res)).toEqual([`Pokémon Évolutions ${MARKER}`, `Copa do Mundo 2026 ${MARKER}`]);
    expect(copa).toEqual({
      id: row.id,
      favoritedAt: row.createdAt.toISOString(),
      album: {
        id: albumIds.copa,
        title: `Copa do Mundo 2026 ${MARKER}`,
        publisher: 'Panini',
        totalCards: 54,
        coverUrl: null,
      },
      progress: { ownedCards: 2, totalCards: 54, percentage: 3.7 },
    });
    expect(pokemon).toMatchObject({ album: { publisher: null, totalCards: 120 }, progress: null });
    expect((res.body as { meta: unknown }).meta).toEqual({
      page: 1,
      pageSize: 20,
      total: 2,
      totalPages: 1,
    });
  });

  it('CCD014 R9: marcar mais uma carta como possuída sobe a porcentagem do álbum favorito', async () => {
    const { id: collectionId } = await prisma.collection.findUniqueOrThrow({
      where: { userId: collector.id },
    });
    const card = await prisma.card.create({
      data: { name: `Copa 3 ${MARKER}`, number: 'C3', albumId: albumIds.copa },
    });
    await prisma.collectionCard.create({
      data: { collectionId, cardId: card.id, status: 'OWNED' },
    });

    const [, copa] = dataOf<FavoriteAlbum[]>(await listAlbums());

    expect(copa?.progress).toEqual({ ownedCards: 3, totalCards: 54, percentage: 5.56 });
  });

  it('CA12 e CA14: a busca nos álbuns ignora maiúsculas e acentos, e a paginação divide a lista', async () => {
    const [byAccent, byCase, wildcard, secondPage] = await Promise.all([
      listAlbums({ q: 'pokemon evolutions' }),
      listAlbums({ q: 'COPA' }),
      listAlbums({ q: '%' }),
      listAlbums({ page: '2', pageSize: '1' }),
    ]);

    expect(titlesOf(byAccent)).toEqual([`Pokémon Évolutions ${MARKER}`]);
    expect(titlesOf(byCase)).toEqual([`Copa do Mundo 2026 ${MARKER}`]);
    expect(titlesOf(wildcard)).toEqual([]);
    expect(titlesOf(secondPage)).toEqual([`Copa do Mundo 2026 ${MARKER}`]);
    expect((secondPage.body as { meta: unknown }).meta).toEqual({
      page: 2,
      pageSize: 1,
      total: 2,
      totalPages: 2,
    });
  });

  it('o mesmo álbum favoritado por quem não tem coleção vem sem progresso, sem criar a coleção', async () => {
    await favoriteAlbum(albumIds.copa, newcomer.token);

    const res = await listAlbums({}, newcomer.token);

    expect(dataOf<FavoriteAlbum[]>(res).map(({ progress }) => progress)).toEqual([null]);
    expect(await prisma.collection.count({ where: { userId: newcomer.id } })).toBe(0);
  });

  it('CA11: o álbum que fica inativo ou é excluído depois de favoritado sai da lista e do resumo', async () => {
    await prisma.favorite.createMany({
      data: [albumIds.inactive, albumIds.deleted].map((albumId) => ({
        userId: collector.id,
        type: 'ALBUM' as const,
        albumId,
      })),
    });

    const [res, summary] = await Promise.all([listAlbums(), summaryOf(collector.token)]);

    expect(titlesOf(res)).toHaveLength(2);
    expect(summary).toEqual({ cards: 0, albums: 2, groups: 0, total: 2 });
    expect(await summaryOf(newcomer.token)).toEqual({ cards: 0, albums: 1, groups: 0, total: 1 });
  });

  it('CA3 e CA10: remover e favoritar de novo grava outra linha e o álbum volta ao topo', async () => {
    const albumId = await createAlbum('Destinos Brilhantes');
    await favoriteAlbum(albumId);
    await request(app).delete(`${FAVORITES}/albums/${albumId}`).set(as(collector.token));

    const res = await favoriteAlbum(albumId);

    expect(dataOf(res)).toEqual({ favorited: true });
    const rows = await prisma.favorite.findMany({ where: { userId: collector.id, albumId } });
    expect(rows).toHaveLength(2);
    expect(rows.filter(({ deletedAt }) => deletedAt === null)).toHaveLength(1);
    expect(titlesOf(await listAlbums())[0]).toBe(`Destinos Brilhantes ${MARKER}`);
  });
});
