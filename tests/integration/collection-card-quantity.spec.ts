import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import type { CollectionCardStatus, UserRole } from '@/generated/prisma/enums';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

const app = createApp();
const MARKER = `quantidade-${crypto.randomUUID().slice(0, 8)}`;
const BASE = '/api/v1/collections/me/cards';

interface TestUser {
  id: string;
  role: UserRole;
}

interface QuantityBody {
  data: {
    card: { cardId: string; status: CollectionCardStatus; quantity: number };
    album: { progressPercentage: number; counts: { owned: number; duplicateCards: number } };
  };
  error?: string;
}

const users: Record<'collector' | 'outsider' | 'admin', TestUser> = {} as never;
const cards: Record<'owned' | 'triple' | 'missing' | 'never', string> = {} as never;
let collectionId: string;
let albumId: string;

const bearer = ({ id, role }: TestUser) => `Bearer ${signAccessToken({ id, role })}`;

async function setQuantity(user: TestUser, cardId: string, body: object) {
  const response = await request(app)
    .patch(`${BASE}/${cardId}`)
    .set('Authorization', bearer(user))
    .send(body);
  return { status: response.status, body: response.body as QuantityBody };
}

const rowOf = (cardId: string) =>
  prisma.collectionCard.findUnique({
    where: { collectionId_cardId: { collectionId, cardId } },
    select: { status: true, quantity: true },
  });

async function createUser(name: string, role: UserRole): Promise<TestUser> {
  const email = `${MARKER}-${crypto.randomUUID().slice(0, 6)}@cromocard.dev`;
  return prisma.user.create({
    data: { name: `${name} ${MARKER}`, email, role },
    select: { id: true, role: true },
  });
}

async function createCards() {
  albumId = (await prisma.album.create({ data: { title: `${MARKER} Copa`, totalCards: 4 } })).id;
  for (const key of ['owned', 'triple', 'missing', 'never'] as const) {
    const card = await prisma.card.create({
      data: { name: `${MARKER} ${key}`, number: key, albumId },
    });
    cards[key] = card.id;
  }
}

async function markCollector() {
  collectionId = (await prisma.collection.create({ data: { userId: users.collector.id } })).id;
  await prisma.userAlbum.create({ data: { collectionId, albumId } });
  await prisma.collectionCard.createMany({
    data: [
      { collectionId, cardId: cards.owned, status: 'OWNED', quantity: 1 },
      { collectionId, cardId: cards.triple, status: 'DUPLICATE', quantity: 3 },
      { collectionId, cardId: cards.missing, status: 'MISSING', quantity: 1 },
    ],
  });
}

beforeAll(async () => {
  users.collector = await createUser('Colecionadora', 'CUSTOMER');
  users.outsider = await createUser('Sem o álbum', 'SELLER');
  users.admin = await createUser('Admin', 'ADMIN');
  await createCards();
  await markCollector();
});

afterAll(async () => {
  const userIds = Object.values(users).map(({ id }) => id);
  const ofUsers = { collection: { userId: { in: userIds } } };
  await prisma.collectionCard.deleteMany({ where: ofUsers });
  await prisma.userAlbum.deleteMany({ where: ofUsers });
  await prisma.collection.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.card.deleteMany({ where: { name: { startsWith: MARKER } } });
  await prisma.album.deleteMany({ where: { title: { startsWith: MARKER } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
});

describe('PATCH /collections/me/cards/:cardId com quantity (CCD017)', () => {
  it('CA1 e CA6: "+" na possuída com 1 grava 2 unidades e a carta fica repetida', async () => {
    const { status, body } = await setQuantity(users.collector, cards.owned, { quantity: 2 });

    expect(status).toBe(200);
    expect(body.data.card).toEqual({ cardId: cards.owned, status: 'DUPLICATE', quantity: 2 });
    expect(body.data.album.counts).toMatchObject({ owned: 2, duplicateCards: 2 });
    expect(await rowOf(cards.owned)).toEqual({ status: 'DUPLICATE', quantity: 2 });
  });

  it('R3: o valor digitado 1 numa repetida a deixa possuída com 1 unidade', async () => {
    const { body } = await setQuantity(users.collector, cards.triple, { quantity: 1 });

    expect(body.data.card).toEqual({ cardId: cards.triple, status: 'OWNED', quantity: 1 });
    expect(body.data.album.progressPercentage).toBe(50);
  });

  it.each([
    ['negativo', -1],
    ['zero', 0],
    ['acima de 999', 1000],
    ['decimal', 2.5],
    ['em texto', 'abc'],
  ])('CA2: o valor %s responde 400 VALIDATION_ERROR e nada é salvo', async (_name, quantity) => {
    const before = await rowOf(cards.owned);

    const response = await setQuantity(users.collector, cards.owned, { quantity });

    expect([response.status, response.body.error]).toEqual([400, 'VALIDATION_ERROR']);
    expect(await rowOf(cards.owned)).toEqual(before);
  });

  it('R5: status e quantidade juntos respondem 400', async () => {
    const response = await setQuantity(users.collector, cards.owned, {
      status: 'OWNED',
      quantity: 2,
    });

    expect([response.status, response.body.error]).toEqual([400, 'VALIDATION_ERROR']);
  });

  it.each([
    ['marcada como faltante (o seed grava MISSING com 1)', 'missing' as const],
    ['nunca marcada', 'never' as const],
  ])('CA7: a carta %s responde 422 CARD_NOT_OWNED', async (_name, key) => {
    const before = await rowOf(cards[key]);

    const response = await setQuantity(users.collector, cards[key], { quantity: 2 });

    expect([response.status, response.body.error]).toEqual([422, 'CARD_NOT_OWNED']);
    expect(await rowOf(cards[key])).toEqual(before);
  });

  it('CA3: sem login responde 401', async () => {
    const response = await request(app).patch(`${BASE}/${cards.owned}`).send({ quantity: 2 });

    expect(response.status).toBe(401);
  });

  it('CA3: quem não tem o álbum recebe 404 e a coleção da outra cliente não muda', async () => {
    const before = await rowOf(cards.owned);

    const response = await setQuantity(users.outsider, cards.owned, { quantity: 5 });

    expect([response.status, response.body.error]).toEqual([404, 'COLLECTION_CARD_NOT_FOUND']);
    expect(await rowOf(cards.owned)).toEqual(before);
  });

  it('R1: o ADMIN recebe 403 (L1)', async () => {
    const response = await setQuantity(users.admin, cards.owned, { quantity: 2 });

    expect(response.status).toBe(403);
  });
});
