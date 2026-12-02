import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import type { CollectionCardStatus, UserRole } from '@/generated/prisma/enums';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

/** CCD019: o progresso do detalhe sai do total do álbum e das contagens que o detalhe e a marcação devolvem. */
const app = createApp();
const MARKER = `progresso-${crypto.randomUUID().slice(0, 8)}`;
const ALBUMS = '/api/v1/collections/me/albums';
const CARDS = '/api/v1/collections/me/cards';
const TOTAL_CARDS = 54;

interface TestUser {
  id: string;
  role: UserRole;
}

interface AlbumCounts {
  all: number;
  owned: number;
  missing: number;
  duplicateCards: number;
  extraCopies: number;
}

interface DetailBody {
  data: { totalCards: number; counts: AlbumCounts; estimatedValue: string };
  error?: string;
}

const users: Record<'collector' | 'neighbor' | 'admin', TestUser> = {} as never;
const albums: Record<'copa' | 'withoutTotal' | 'outside', string> = {} as never;
const cardIds = new Map<string, string>();

const bearer = ({ id, role }: TestUser) => `Bearer ${signAccessToken({ id, role })}`;
const cardOf = (key: number | string) => cardIds.get(String(key))!;
const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index);

async function detailOf(albumId: string, user?: TestUser) {
  const call = request(app).get(`${ALBUMS}/${albumId}`);
  const response = user ? await call.set('Authorization', bearer(user)) : await call;
  return { status: response.status, body: response.body as DetailBody };
}

async function mark(user: TestUser, cardId: string, status: CollectionCardStatus) {
  const response = await request(app)
    .patch(`${CARDS}/${cardId}`)
    .set('Authorization', bearer(user))
    .send({ status });
  return response.body as { data: { album: { counts: AlbumCounts } } };
}

async function createUser(name: string, role: UserRole): Promise<TestUser> {
  const email = `${MARKER}-${crypto.randomUUID().slice(0, 6)}@cromocard.dev`;
  return prisma.user.create({
    data: { name: `${name} ${MARKER}`, email, role },
    select: { id: true, role: true },
  });
}

async function createAlbum(title: string, totalCards: number, keys: string[]) {
  const album = await prisma.album.create({ data: { title: `${MARKER} ${title}`, totalCards } });
  for (const key of keys) {
    const card = await prisma.card.create({
      data: { name: `${MARKER} Carta ${key}`, number: key, albumId: album.id },
    });
    cardIds.set(key, card.id);
  }
  return album.id;
}

async function addCollection(user: TestUser, albumIds: string[]) {
  const { id } = await prisma.collection.create({ data: { userId: user.id } });
  await prisma.userAlbum.createMany({
    data: albumIds.map((albumId) => ({ collectionId: id, albumId })),
  });
  return id;
}

type Mark = [key: number | string, status: CollectionCardStatus, quantity: number, deleted?: true];

/** 44 de 54 possuídas: 38 com uma unidade e 6 repetidas com 2 (6 a mais); a #45 marcada como falta. */
const collectorMarks: Mark[] = [
  ...range(1, 38).map((key): Mark => [key, 'OWNED', 1]),
  ...range(39, 44).map((key): Mark => [key, 'DUPLICATE', 2]),
  [45, 'MISSING', 1],
  [50, 'DUPLICATE', 5, true],
  ['sem-total-1', 'OWNED', 1],
];

async function markCollection(collectionId: string) {
  await prisma.collectionCard.createMany({
    data: collectorMarks.map(([key, status, quantity, deleted]) => ({
      collectionId,
      cardId: cardOf(key),
      status,
      quantity,
      deletedAt: deleted ? new Date() : null,
    })),
  });
}

/** Média de venda em 30 dias: #01 = 110 e #40 = 200; a #02 vendeu antes da janela e a #45 não é possuída. */
async function addSales() {
  const sales: [key: number, price: number, days: number][] = [
    [1, 100, 5],
    [1, 120, 20],
    [40, 200, 3],
    [2, 300, 40],
    [45, 999, 2],
  ];
  await prisma.priceHistory.createMany({
    data: sales.map(([key, price, days]) => ({
      cardId: cardOf(key),
      price,
      referenceDate: daysAgo(days),
      source: 'SALE',
    })),
  });
}

beforeAll(async () => {
  users.collector = await createUser('Colecionadora', 'CUSTOMER');
  users.neighbor = await createUser('Vizinho', 'SELLER');
  users.admin = await createUser('Admin', 'ADMIN');
  albums.copa = await createAlbum(
    'Copa do Mundo 2026',
    TOTAL_CARDS,
    range(1, TOTAL_CARDS).map(String),
  );
  albums.withoutTotal = await createAlbum('Sem total', 0, ['sem-total-1', 'sem-total-2']);
  albums.outside = await createAlbum('Fora da coleção', 1, ['fora-1']);
  const collectorCollection = await addCollection(users.collector, [
    albums.copa,
    albums.withoutTotal,
  ]);
  await addCollection(users.neighbor, [albums.copa]);
  await markCollection(collectorCollection);
  await addSales();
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
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
});

describe('CCD019 — progresso no GET /collections/me/albums/:albumId', () => {
  it('CA1: 44 possuídas de 54, com 6 cópias a mais e o valor estimado das possuídas', async () => {
    const { status, body } = await detailOf(albums.copa, users.collector);

    expect(status).toBe(200);
    expect(body.data).toMatchObject({
      totalCards: TOTAL_CARDS,
      counts: { all: 54, owned: 44, missing: 10, duplicateCards: 6, extraCopies: 6 },
      estimatedValue: '310.00',
    });
  });

  it('CA4: o álbum sem total de cartas devolve totalCards 0 com as possuídas dele', async () => {
    const { body } = await detailOf(albums.withoutTotal, users.collector);

    expect(body.data).toMatchObject({ totalCards: 0, counts: { all: 2, owned: 1 } });
  });

  it('CA5: sem nenhuma carta possuída, 0 de 54, sem cópias a mais e sem valor', async () => {
    const { body } = await detailOf(albums.copa, users.neighbor);

    expect(body.data).toMatchObject({
      totalCards: TOTAL_CARDS,
      counts: { owned: 0, extraCopies: 0 },
      estimatedValue: '0.00',
    });
  });

  it('CA6: marcar Possuo leva a 45 de 54 na resposta da marcação e no detalhe', async () => {
    const marking = await mark(users.collector, cardOf(45), 'OWNED');

    expect(marking.data.album.counts).toMatchObject({ owned: 45, missing: 9 });
    expect((await detailOf(albums.copa, users.collector)).body.data.counts.owned).toBe(45);
  });

  it('CA6: marcar Repetida soma uma cópia a mais nas contagens da marcação', async () => {
    const marking = await mark(users.collector, cardOf(1), 'DUPLICATE');

    expect(marking.data.album.counts).toMatchObject({ duplicateCards: 7, extraCopies: 7 });
  });

  it('CA7: sem login responde 401', async () => {
    expect((await detailOf(albums.copa)).status).toBe(401);
  });

  it('CA7: álbum fora da coleção do cliente responde 404 COLLECTION_ALBUM_NOT_FOUND', async () => {
    const { status, body } = await detailOf(albums.outside, users.collector);

    expect([status, body.error]).toEqual([404, 'COLLECTION_ALBUM_NOT_FOUND']);
  });

  it('R1: o ADMIN recebe 403 (L9)', async () => {
    expect((await detailOf(albums.copa, users.admin)).status).toBe(403);
  });
});
