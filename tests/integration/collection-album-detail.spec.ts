import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import type { CollectionCardStatus, PriceSource, UserRole } from '@/generated/prisma/enums';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

const app = createApp();
const MARKER = `detalhe-${crypto.randomUUID().slice(0, 8)}`;
const BASE = '/api/v1/collections/me/albums';
const PUBLISHED_CARDS = 54;

interface TestUser {
  id: string;
  role: UserRole;
}

interface CardItem {
  cardId: string;
  number: string | null;
  status: CollectionCardStatus;
  quantity: number;
  [field: string]: unknown;
}

interface CardsBody {
  data: CardItem[];
  meta: { page: number; pageSize: number; total: number; totalPages: number };
}

const users: Record<'collector' | 'neighbor' | 'admin', TestUser> = {} as never;
const albums: Record<'copa' | 'destinos' | 'empty' | 'outside' | 'removed' | 'deleted', string> =
  {} as never;
const cardIdByNumber = new Map<string, string>();
let categoryId: string;
let draftCardId: string;
let deletedCardId: string;
let collectorCollectionId: string;

const bearer = ({ id, role }: TestUser) => `Bearer ${signAccessToken({ id, role })}`;
const get = (path: string, user: TestUser) =>
  request(app).get(path).set('Authorization', bearer(user));
const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);
const cardOf = (number: number) => cardIdByNumber.get(String(number))!;
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index);

async function cardsOf(user: TestUser, albumId: string, query = '') {
  const response = await get(`${BASE}/${albumId}/cards${query}`, user);
  return { status: response.status, ...(response.body as CardsBody) };
}

async function errorOf(path: string, user?: TestUser) {
  const response = user ? await get(path, user) : await request(app).get(path);
  return { status: response.status, error: (response.body as { error?: string }).error };
}

async function createUser(name: string, role: UserRole): Promise<TestUser> {
  const email = `${MARKER}-${crypto.randomUUID().slice(0, 6)}@cromocard.dev`;
  return prisma.user.create({
    data: { name: `${name} ${MARKER}`, email, role },
    select: { id: true, role: true },
  });
}

async function createAlbum(title: string, totalCards: number, deletedAt?: Date) {
  const album = await prisma.album.create({
    data: { title: `${MARKER} ${title}`, publisher: 'Panini', totalCards, categoryId, deletedAt },
  });
  return album.id;
}

async function createCatalog() {
  categoryId = (await prisma.category.create({ data: { name: `${MARKER} Futebol` } })).id;
  albums.copa = await createAlbum('Copa do Mundo 2026', PUBLISHED_CARDS);
  albums.destinos = await createAlbum('Destinos Brilhantes', 1);
  albums.empty = await createAlbum('Vazio', 0);
  albums.outside = await createAlbum('Fora da coleção', 1);
  albums.removed = await createAlbum('Removido da coleção', 1);
  albums.deleted = await createAlbum('Excluído do catálogo', 1, new Date());
}

async function createCards() {
  for (const number of range(1, PUBLISHED_CARDS)) {
    const card = await prisma.card.create({
      data: {
        name: `${MARKER} Carta ${String(number)}`,
        number: String(number),
        albumId: albums.copa,
        description: number === 1 ? 'Bélgica • Goleiro (GK)' : null,
        variants: number === 1 ? ' BASE FOIL , HOLO PRIZM' : null,
      },
    });
    cardIdByNumber.set(String(number), card.id);
  }
  const extra = (number: string, data: object) =>
    prisma.card.create({
      data: { name: `${MARKER} Carta ${number}`, number, albumId: albums.copa, ...data },
    });
  draftCardId = (await extra('55', { status: 'DRAFT' })).id;
  deletedCardId = (await extra('56', { deletedAt: new Date() })).id;
  await prisma.card.create({
    data: { name: `${MARKER} Pikachu`, number: '1', albumId: albums.destinos },
  });
}

async function addCollection(user: TestUser, albumIds: string[], removedAlbumId?: string) {
  const { id } = await prisma.collection.create({ data: { userId: user.id } });
  await prisma.userAlbum.createMany({
    data: albumIds.map((albumId) => ({
      collectionId: id,
      albumId,
      deletedAt: albumId === removedAlbumId ? new Date() : null,
    })),
  });
  return id;
}

type Mark = [cardId: string, status: CollectionCardStatus, quantity?: number, deleted?: boolean];

async function mark(collectionId: string, marks: Mark[]) {
  await prisma.collectionCard.createMany({
    data: marks.map(([cardId, status, quantity = 1, deleted]) => ({
      collectionId,
      cardId,
      status,
      quantity,
      deletedAt: deleted ? new Date() : null,
    })),
  });
}

const collectorMarks = (): Mark[] => [
  ...range(1, 37).map((number): Mark => [cardOf(number), 'OWNED']),
  ...range(38, 44).map((number): Mark => [cardOf(number), 'DUPLICATE', number === 38 ? 3 : 2]),
  ...range(45, 47).map((number): Mark => [cardOf(number), 'MISSING', 1]),
  [cardOf(54), 'DUPLICATE', 2, true],
  [draftCardId, 'OWNED'],
  [deletedCardId, 'OWNED'],
];

type PricePoint = [number: number, price: number, days: number, source?: PriceSource];

async function addPrices(points: PricePoint[], deletedAt?: Date) {
  await prisma.priceHistory.createMany({
    data: points.map(([number, price, days, source = 'SALE']) => ({
      cardId: cardOf(number),
      price,
      referenceDate: daysAgo(days),
      source,
      deletedAt,
    })),
  });
}

beforeAll(async () => {
  users.collector = await createUser('Elisa', 'CUSTOMER');
  users.neighbor = await createUser('Bruno', 'SELLER');
  users.admin = await createUser('Admin', 'ADMIN');
  await createCatalog();
  await createCards();
  const ownAlbums = [albums.copa, albums.destinos, albums.empty, albums.removed, albums.deleted];
  collectorCollectionId = await addCollection(users.collector, ownAlbums, albums.removed);
  await mark(collectorCollectionId, collectorMarks());
  await addCollection(users.neighbor, [albums.copa]);
  await addPrices([
    [1, 100, 5],
    [1, 120, 20],
    [1, 999, 5, 'LISTING'],
    [1, 50, 40],
  ]);
  await addPrices([[1, 500, 3]], new Date());
});

afterAll(async () => {
  const userIds = Object.values(users).map(({ id }) => id);
  const ofUsers = { collection: { userId: { in: userIds } } };
  await prisma.collectionCard.deleteMany({ where: ofUsers });
  await prisma.userAlbum.deleteMany({ where: ofUsers });
  await prisma.collection.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.priceHistory.deleteMany({ where: { card: { name: { startsWith: MARKER } } } });
  await prisma.card.deleteMany({ where: { name: { startsWith: MARKER } } });
  await prisma.album.deleteMany({ where: { title: { startsWith: MARKER } } });
  await prisma.category.deleteMany({ where: { name: { startsWith: MARKER } } });
  await prisma.userAchievement.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
});

describe('GET /api/v1/collections/me/albums/:albumId', () => {
  it('CA1: devolve o cabeçalho do álbum da coleção e as contagens das abas', async () => {
    const response = await get(`${BASE}/${albums.copa}`, users.collector);

    expect(response.status).toBe(200);
    expect((response.body as { data: unknown }).data).toMatchObject({
      albumId: albums.copa,
      title: `${MARKER} Copa do Mundo 2026`,
      publisher: 'Panini',
      coverUrl: null,
      totalCards: PUBLISHED_CARDS,
      category: { id: categoryId, name: `${MARKER} Futebol` },
      counts: { all: 54, owned: 44, missing: 10, duplicateCards: 7 },
    });
  });

  it('CA12: o seletor traz os álbuns ativos da coleção pelo título, sem o removido e o excluído', async () => {
    const response = await get(`${BASE}/${albums.copa}`, users.collector);

    const { collectionAlbums } = (response.body as { data: { collectionAlbums: unknown } }).data;
    expect(collectionAlbums).toEqual([
      { albumId: albums.copa, title: `${MARKER} Copa do Mundo 2026` },
      { albumId: albums.destinos, title: `${MARKER} Destinos Brilhantes` },
      { albumId: albums.empty, title: `${MARKER} Vazio` },
    ]);
  });

  it('CA4: as contagens são as do cliente logado', async () => {
    const response = await get(`${BASE}/${albums.copa}`, users.neighbor);

    expect((response.body as { data: { counts: unknown } }).data.counts).toEqual({
      all: 54,
      owned: 0,
      missing: 54,
      duplicateCards: 0,
      extraCopies: 0,
    });
  });

  it('R11: a categoria excluída não aparece no cabeçalho', async () => {
    const lonely = await prisma.category.create({
      data: { name: `${MARKER} Excluída`, deletedAt: new Date() },
    });
    await prisma.album.update({ where: { id: albums.empty }, data: { categoryId: lonely.id } });

    const response = await get(`${BASE}/${albums.empty}`, users.collector);

    await prisma.album.update({ where: { id: albums.empty }, data: { categoryId } });
    expect((response.body as { data: { category: unknown } }).data.category).toBeNull();
  });
});

describe('GET /api/v1/collections/me/albums/:albumId/cards', () => {
  it('CA11: as 24 primeiras cartas pela ordem natural do número e a paginação', async () => {
    const { status, data, meta } = await cardsOf(users.collector, albums.copa);

    expect(status).toBe(200);
    expect(data.map(({ number }) => number)).toEqual(range(1, 24).map(String));
    expect(meta).toEqual({ page: 1, pageSize: 24, total: 54, totalPages: 3 });
  });

  it('CA11: "Carregar mais" traz a página seguinte, sem repetir nem pular cartas', async () => {
    const pages = await Promise.all(
      [1, 2, 3].map((page) => cardsOf(users.collector, albums.copa, `?page=${String(page)}`)),
    );

    const numbers = pages.flatMap(({ data }) => data.map(({ number }) => number));
    expect(numbers).toEqual(range(1, 54).map(String));
  });

  it('CA2: a carta em rascunho e a excluída não aparecem', async () => {
    const { data, meta } = await cardsOf(users.collector, albums.copa, '?pageSize=96');

    const ids = data.map(({ cardId }) => cardId);
    expect(meta.total).toBe(PUBLISHED_CARDS);
    expect(ids).not.toContain(draftCardId);
    expect(ids).not.toContain(deletedCardId);
  });

  it('R9: a carta traz número, subtítulo, a primeira variante e o preço médio só das vendas de 30 dias', async () => {
    const { data } = await cardsOf(users.collector, albums.copa);

    expect(data[0]).toEqual({
      cardId: cardOf(1),
      number: '1',
      name: `${MARKER} Carta 1`,
      description: 'Bélgica • Goleiro (GK)',
      variant: 'BASE FOIL',
      frontImageUrl: null,
      status: 'OWNED',
      quantity: 1,
      averagePrice: '110.00',
    });
    expect(data[1]).toMatchObject({ variant: null, description: null, averagePrice: null });
  });

  it('R5: repetida com a quantidade; marcada como faltante, sem marcação ou com a marcação excluída vem faltante com 0', async () => {
    const { data } = await cardsOf(users.collector, albums.copa, '?pageSize=96');
    const byNumber = (number: number) => data.find((card) => card.number === String(number));

    expect(byNumber(38)).toMatchObject({ status: 'DUPLICATE', quantity: 3 });
    expect(byNumber(45)).toMatchObject({ status: 'MISSING', quantity: 0 });
    expect(byNumber(50)).toMatchObject({ status: 'MISSING', quantity: 0 });
    expect(byNumber(54)).toMatchObject({ status: 'MISSING', quantity: 0 });
  });

  it('CA10: a aba Faltantes traz as 10 cartas restantes com quantidade 0', async () => {
    const { data, meta } = await cardsOf(users.collector, albums.copa, '?status=MISSING');

    expect(meta.total).toBe(10);
    expect(data.map(({ number }) => number)).toEqual(range(45, 54).map(String));
    expect(data.every(({ status, quantity }) => status === 'MISSING' && quantity === 0)).toBe(true);
  });

  it('R10: a aba Possuo inclui as repetidas, e a aba Repetidas só as repetidas', async () => {
    const owned = await cardsOf(users.collector, albums.copa, '?status=OWNED&pageSize=96');
    const duplicates = await cardsOf(users.collector, albums.copa, '?status=DUPLICATE');

    expect(owned.meta.total).toBe(44);
    expect(new Set(owned.data.map(({ status }) => status))).toEqual(
      new Set(['OWNED', 'DUPLICATE']),
    );
    expect(duplicates.data.map(({ number }) => number)).toEqual(range(38, 44).map(String));
  });

  it('CA4: a carta repetida de um cliente aparece faltante para outro que não a marcou', async () => {
    const { data } = await cardsOf(users.neighbor, albums.copa, '?pageSize=96');

    expect(data.find(({ cardId }) => cardId === cardOf(38))).toMatchObject({
      status: 'MISSING',
      quantity: 0,
    });
  });

  it('CA12: o outro álbum da coleção traz as cartas dele', async () => {
    const { data } = await cardsOf(users.collector, albums.destinos);

    expect(data.map(({ name }) => name)).toEqual([`${MARKER} Pikachu`]);
  });

  it('CA5: álbum sem cartas publicadas devolve a lista vazia', async () => {
    const { status, data, meta } = await cardsOf(users.collector, albums.empty);

    expect(status).toBe(200);
    expect(data).toEqual([]);
    expect(meta.total).toBe(0);
  });
});

describe('Acesso ao detalhe do álbum da coleção', () => {
  const paths = () => [`${BASE}/${albums.copa}`, `${BASE}/${albums.copa}/cards`];

  it('CA6: sem login, as duas rotas respondem 401', async () => {
    for (const path of paths()) {
      expect(await errorOf(path)).toEqual({ status: 401, error: 'UNAUTHORIZED' });
    }
  });

  it('R1: o administrador recebe 403', async () => {
    for (const path of paths()) {
      expect((await errorOf(path, users.admin)).status).toBe(403);
    }
  });

  it('CA9: álbum fora da coleção, removido dela ou excluído do catálogo responde 404', async () => {
    for (const albumId of [albums.outside, albums.removed, albums.deleted]) {
      expect(await errorOf(`${BASE}/${albumId}`, users.collector)).toEqual({
        status: 404,
        error: 'COLLECTION_ALBUM_NOT_FOUND',
      });
      expect((await errorOf(`${BASE}/${albumId}/cards`, users.collector)).status).toBe(404);
    }
  });

  it('CA9: o álbum do outro cliente não está na coleção de quem não o adicionou', async () => {
    expect((await errorOf(`${BASE}/${albums.destinos}`, users.neighbor)).status).toBe(404);
  });

  it('VALIDATION_ERROR: álbum que não é uuid, aba ou página inválida respondem 400', async () => {
    const invalid = [
      `${BASE}/copa`,
      `${BASE}/${albums.copa}/cards?status=VENDIDA`,
      `${BASE}/${albums.copa}/cards?pageSize=97`,
    ];
    for (const path of invalid) {
      expect(await errorOf(path, users.collector)).toEqual({
        status: 400,
        error: 'VALIDATION_ERROR',
      });
    }
  });
});
