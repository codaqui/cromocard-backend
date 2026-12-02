import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import type { CollectionCardStatus, UserRole } from '@/generated/prisma/enums';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

const app = createApp();
const MARKER = `marcacao-${crypto.randomUUID().slice(0, 8)}`;
const BASE = '/api/v1/collections/me/cards';
const TOTAL_CARDS = 54;

interface TestUser {
  id: string;
  role: UserRole;
}

interface MarkingBody {
  data: {
    card: { cardId: string; status: CollectionCardStatus; quantity: number };
    album: {
      albumId: string;
      progressPercentage: number;
      counts: {
        all: number;
        owned: number;
        missing: number;
        duplicateCards: number;
        extraCopies: number;
      };
    };
  };
  error?: string;
}

const users: Record<'collector' | 'neighbor' | 'admin', TestUser> = {} as never;
const cards = new Map<string, string>();
let copaId: string;
let collectorCollectionId: string;
let neighborCollectionId: string;

const bearer = ({ id, role }: TestUser) => `Bearer ${signAccessToken({ id, role })}`;
const cardOf = (key: number | string) => cards.get(String(key))!;
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index);

async function markCard(user: TestUser, cardId: string, status: string) {
  const response = await request(app)
    .patch(`${BASE}/${cardId}`)
    .set('Authorization', bearer(user))
    .send({ status });
  return { status: response.status, body: response.body as MarkingBody };
}

const rowsOf = (collectionId: string, cardId: string) =>
  prisma.collectionCard.findMany({ where: { collectionId, cardId } });

async function progressOf(collectionId: string) {
  const userAlbum = await prisma.userAlbum.findUniqueOrThrow({
    where: { collectionId_albumId: { collectionId, albumId: copaId } },
  });
  return userAlbum.progressPercentage.toNumber();
}

async function createUser(name: string, role: UserRole): Promise<TestUser> {
  const email = `${MARKER}-${crypto.randomUUID().slice(0, 6)}@cromocard.dev`;
  return prisma.user.create({
    data: { name: `${name} ${MARKER}`, email, role },
    select: { id: true, role: true },
  });
}

async function createCard(key: string, albumId: string | null, data: object = {}) {
  const card = await prisma.card.create({
    data: { name: `${MARKER} Carta ${key}`, number: key, albumId, ...data },
  });
  cards.set(key, card.id);
}

async function createCatalog() {
  const createAlbum = (title: string, totalCards: number) =>
    prisma.album.create({ data: { title: `${MARKER} ${title}`, totalCards } });
  copaId = (await createAlbum('Copa do Mundo 2026', TOTAL_CARDS)).id;
  const outsideId = (await createAlbum('Fora da coleção', 1)).id;
  const removedId = (await createAlbum('Removido da coleção', 1)).id;
  for (const number of range(1, TOTAL_CARDS)) await createCard(String(number), copaId);
  await createCard('rascunho', copaId, { status: 'DRAFT' });
  await createCard('excluida', copaId, { deletedAt: new Date() });
  await createCard('fora', outsideId);
  await createCard('removido', removedId);
  await createCard('avulsa', null);
  return removedId;
}

async function addCollection(user: TestUser, removedAlbumId: string) {
  const { id } = await prisma.collection.create({ data: { userId: user.id } });
  await prisma.userAlbum.createMany({
    data: [
      { collectionId: id, albumId: copaId },
      { collectionId: id, albumId: removedAlbumId, deletedAt: new Date() },
    ],
  });
  return id;
}

type Mark = [key: number, status: CollectionCardStatus, quantity: number, deleted?: boolean];

const collectorMarks: Mark[] = [
  ...range(1, 43)
    .filter((number) => number !== 9)
    .map((number): Mark => [number, 'OWNED', 1]),
  [44, 'DUPLICATE', 3],
  [45, 'MISSING', 1],
  [50, 'DUPLICATE', 3, true],
];

async function markCollector() {
  await prisma.collectionCard.createMany({
    data: collectorMarks.map(([key, status, quantity, deleted]) => ({
      collectionId: collectorCollectionId,
      cardId: cardOf(key),
      status,
      quantity,
      deletedAt: deleted ? new Date() : null,
    })),
  });
}

beforeAll(async () => {
  users.collector = await createUser('Colecionadora', 'CUSTOMER');
  users.neighbor = await createUser('Vizinho', 'SELLER');
  users.admin = await createUser('Admin', 'ADMIN');
  const removedAlbumId = await createCatalog();
  collectorCollectionId = await addCollection(users.collector, removedAlbumId);
  neighborCollectionId = await addCollection(users.neighbor, removedAlbumId);
  await markCollector();
});

afterAll(async () => {
  const userIds = Object.values(users).map(({ id }) => id);
  const ofUsers = { collection: { userId: { in: userIds } } };
  await prisma.collectionCard.deleteMany({ where: ofUsers });
  await prisma.userAlbum.deleteMany({ where: ofUsers });
  await prisma.collection.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.auditLog.deleteMany({ where: { adminId: users.admin.id } });
  await prisma.card.deleteMany({ where: { name: { startsWith: MARKER } } });
  await prisma.album.deleteMany({ where: { title: { startsWith: MARKER } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
});

describe('PATCH /collections/me/cards/:cardId', () => {
  it('CA1: Possuo na #09 de 54 com 43 possuídas grava OWNED e o progresso passa a 81,48', async () => {
    const { status, body } = await markCard(users.collector, cardOf(9), 'OWNED');

    expect(status).toBe(200);
    expect(body.data).toEqual({
      card: { cardId: cardOf(9), status: 'OWNED', quantity: 1 },
      album: {
        albumId: copaId,
        progressPercentage: 81.48,
        counts: { all: 54, owned: 44, missing: 10, duplicateCards: 1, extraCopies: 2 },
      },
    });
    expect(await rowsOf(collectorCollectionId, cardOf(9))).toMatchObject([
      { status: 'OWNED', quantity: 1, deletedAt: null },
    ]);
    expect(await progressOf(collectorCollectionId)).toBe(81.48);
  });

  it('CA2: a marcação excluída é restaurada com OWNED, sem criar outra linha', async () => {
    const [before] = await rowsOf(collectorCollectionId, cardOf(50));

    const { status } = await markCard(users.collector, cardOf(50), 'OWNED');

    expect(status).toBe(200);
    expect(await rowsOf(collectorCollectionId, cardOf(50))).toMatchObject([
      { id: before!.id, status: 'OWNED', quantity: 1, deletedAt: null },
    ]);
  });

  it('CA3: Falta na possuída grava MISSING com 0 e o progresso do álbum cai', async () => {
    const before = await progressOf(collectorCollectionId);

    const { body } = await markCard(users.collector, cardOf(1), 'MISSING');

    expect(body.data.card).toEqual({ cardId: cardOf(1), status: 'MISSING', quantity: 0 });
    expect(body.data.album.progressPercentage).toBeLessThan(before);
    expect(await progressOf(collectorCollectionId)).toBe(body.data.album.progressPercentage);
  });

  it('CA5: Repetida na possuída leva a DUPLICATE com 2 unidades', async () => {
    const { body } = await markCard(users.collector, cardOf(2), 'DUPLICATE');

    expect(body.data.card).toEqual({ cardId: cardOf(2), status: 'DUPLICATE', quantity: 2 });
    expect(await rowsOf(collectorCollectionId, cardOf(2))).toMatchObject([
      { status: 'DUPLICATE', quantity: 2 },
    ]);
  });

  it('CA6: Repetida na carta nunca marcada fica DUPLICATE com 2 e o progresso sobe', async () => {
    const before = await progressOf(collectorCollectionId);

    const { body } = await markCard(users.collector, cardOf(51), 'DUPLICATE');

    expect(body.data.card).toEqual({ cardId: cardOf(51), status: 'DUPLICATE', quantity: 2 });
    expect(body.data.album.progressPercentage).toBeGreaterThan(before);
  });

  it('CA11: Possuo na repetida de 3 volta a OWNED com 1 unidade', async () => {
    const { body } = await markCard(users.collector, cardOf(44), 'OWNED');

    expect(body.data.card).toEqual({ cardId: cardOf(44), status: 'OWNED', quantity: 1 });
  });

  it.each([
    ['R14: Possuo na carta já possuída', 3, 'OWNED'],
    ['R5: Falta na carta faltante (o seed grava MISSING com 1)', 45, 'MISSING'],
    ['R15: Repetida na carta já repetida', 2, 'DUPLICATE'],
  ])('%s responde 422 CARD_STATUS_UNCHANGED', async (_name, key, status) => {
    const before = await rowsOf(collectorCollectionId, cardOf(key));

    const response = await markCard(users.collector, cardOf(key), status);

    expect([response.status, response.body.error]).toEqual([422, 'CARD_STATUS_UNCHANGED']);
    expect(await rowsOf(collectorCollectionId, cardOf(key))).toEqual(before);
  });

  it.each([
    ['CA13: carta de álbum fora da coleção', 'fora'],
    ['L11: carta avulsa', 'avulsa'],
    ['R1: carta de álbum removido da coleção', 'removido'],
    ['R1: carta em rascunho', 'rascunho'],
    ['R1: carta excluída do catálogo', 'excluida'],
  ])('%s responde 404 e nada é gravado', async (_name, key) => {
    const response = await markCard(users.collector, cardOf(key), 'OWNED');

    expect([response.status, response.body.error]).toEqual([404, 'COLLECTION_CARD_NOT_FOUND']);
    expect(await rowsOf(collectorCollectionId, cardOf(key))).toEqual([]);
  });

  it('CA8: sem login responde 401', async () => {
    const response = await request(app)
      .patch(`${BASE}/${cardOf(9)}`)
      .send({ status: 'OWNED' });

    expect(response.status).toBe(401);
  });

  it('CA8: a marcação de um cliente não muda a coleção do outro', async () => {
    const collectorBefore = await rowsOf(collectorCollectionId, cardOf(9));

    const { body } = await markCard(users.neighbor, cardOf(9), 'DUPLICATE');

    expect(body.data.album.counts).toEqual({
      all: 54,
      owned: 1,
      missing: 53,
      duplicateCards: 1,
      extraCopies: 1,
    });
    expect(await progressOf(neighborCollectionId)).toBe(1.85);
    expect(await rowsOf(collectorCollectionId, cardOf(9))).toEqual(collectorBefore);
  });

  it('R1: o ADMIN recebe 403 (L1)', async () => {
    const response = await markCard(users.admin, cardOf(9), 'OWNED');

    expect(response.status).toBe(403);
  });

  it.each([
    ['status fora do enum', () => cardOf(9), 'VENDIDA'],
    ['carta que não é uuid', () => 'carta-9', 'OWNED'],
  ])('VALIDATION_ERROR: %s responde 400', async (_name, cardId, status) => {
    const response = await markCard(users.collector, cardId(), status);

    expect([response.status, response.body.error]).toEqual([400, 'VALIDATION_ERROR']);
  });

  it('CA9: a carta marcada pela rota não é excluída na Gestão de Catálogo (CCD061)', async () => {
    await markCard(users.collector, cardOf(52), 'OWNED');

    const response = await request(app)
      .delete(`/api/v1/admin/catalog/cards/${cardOf(52)}`)
      .set('Authorization', bearer(users.admin));

    expect([response.status, (response.body as { error: string }).error]).toEqual([
      422,
      'CARD_IN_USE',
    ]);
    expect(
      (await prisma.card.findUniqueOrThrow({ where: { id: cardOf(52) } })).deletedAt,
    ).toBeNull();
  });
});
