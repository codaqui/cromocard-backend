import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import type { CollectionCardStatus, UserRole } from '@/generated/prisma/enums';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

const app = createApp();
const MARKER = `remocao-${crypto.randomUUID().slice(0, 8)}`;
const BASE = '/api/v1/collections/me/cards';
const TOTAL_CARDS = 54;

interface TestUser {
  id: string;
  role: UserRole;
}

interface ActionBody {
  data: {
    card: { cardId: string; status: CollectionCardStatus; quantity: number };
    album: { progressPercentage: number };
  };
  error?: string;
}

const users: Record<'collector' | 'outsider' | 'admin', TestUser> = {} as never;
const cards = new Map<number, string>();
let collectionId: string;
let albumId: string;

const bearer = ({ id, role }: TestUser) => `Bearer ${signAccessToken({ id, role })}`;
const cardOf = (number: number) => cards.get(number)!;
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index);

async function act(user: TestUser, number: number, action: 'decrement' | 'remove') {
  const response = await request(app)
    .post(`${BASE}/${cardOf(number)}/${action}`)
    .set('Authorization', bearer(user));
  return { status: response.status, body: response.body as ActionBody };
}

const rowsOf = (number: number) =>
  prisma.collectionCard.findMany({
    where: { collectionId, cardId: cardOf(number) },
    select: { status: true, quantity: true, deletedAt: true },
  });

async function createUser(name: string, role: UserRole): Promise<TestUser> {
  const email = `${MARKER}-${crypto.randomUUID().slice(0, 6)}@cromocard.dev`;
  return prisma.user.create({
    data: { name: `${name} ${MARKER}`, email, role },
    select: { id: true, role: true },
  });
}

async function createCatalog() {
  albumId = (
    await prisma.album.create({ data: { title: `${MARKER} Copa`, totalCards: TOTAL_CARDS } })
  ).id;
  for (const number of range(1, TOTAL_CARDS)) {
    const card = await prisma.card.create({
      data: { name: `${MARKER} Carta ${String(number)}`, number: String(number), albumId },
    });
    cards.set(number, card.id);
  }
}

type Mark = [number: number, status: CollectionCardStatus, quantity: number];

const collectorMarks: Mark[] = [
  ...range(1, 40).map((number): Mark => [number, 'OWNED', 1]),
  [41, 'DUPLICATE', 3],
  [42, 'DUPLICATE', 3],
  [43, 'DUPLICATE', 2],
  [44, 'DUPLICATE', 2],
  [45, 'MISSING', 1],
];

async function markCollector() {
  collectionId = (await prisma.collection.create({ data: { userId: users.collector.id } })).id;
  await prisma.userAlbum.create({ data: { collectionId, albumId } });
  await prisma.collectionCard.createMany({
    data: collectorMarks.map(([number, status, quantity]) => ({
      collectionId,
      cardId: cardOf(number),
      status,
      quantity,
    })),
  });
}

beforeAll(async () => {
  users.collector = await createUser('Colecionadora', 'CUSTOMER');
  users.outsider = await createUser('Sem o álbum', 'SELLER');
  users.admin = await createUser('Admin', 'ADMIN');
  await createCatalog();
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

describe('POST /collections/me/cards/:cardId/decrement e /remove (CCD018)', () => {
  it('CA1: o "−" em "Qtd: 3" grava 2 unidades', async () => {
    const { status, body } = await act(users.collector, 41, 'decrement');

    expect(status).toBe(200);
    expect(body.data.card).toEqual({ cardId: cardOf(41), status: 'DUPLICATE', quantity: 2 });
    expect(await rowsOf(41)).toMatchObject([{ status: 'DUPLICATE', quantity: 2 }]);
  });

  it('CA2: o "−" na possuída com 1, de 44 possuídas em 54, grava MISSING com 0 e o progresso vai a 79,63', async () => {
    const { body } = await act(users.collector, 1, 'decrement');

    expect(body.data.card).toEqual({ cardId: cardOf(1), status: 'MISSING', quantity: 0 });
    expect(body.data.album.progressPercentage).toBe(79.63);
    expect(await rowsOf(1)).toEqual([{ status: 'MISSING', quantity: 0, deletedAt: null }]);
  });

  it('CA9: o "−" na repetida de 2 volta a OWNED com 1', async () => {
    const { body } = await act(users.collector, 43, 'decrement');

    expect(body.data.card).toEqual({ cardId: cardOf(43), status: 'OWNED', quantity: 1 });
  });

  it('CA3: a lixeira em "Qtd: 3" deixa a carta faltante com 0, sem excluir a linha (ADR-086)', async () => {
    const { body } = await act(users.collector, 42, 'remove');

    expect(body.data.card).toEqual({ cardId: cardOf(42), status: 'MISSING', quantity: 0 });
    expect(await rowsOf(42)).toEqual([{ status: 'MISSING', quantity: 0, deletedAt: null }]);
  });

  it.each([
    ['o "−" na carta marcada como faltante (o seed grava MISSING com 1)', 45, 'decrement' as const],
    ['a lixeira na carta nunca marcada', 50, 'remove' as const],
    ['o "−" na carta que acabou de chegar a 0', 1, 'decrement' as const],
  ])('CA4: %s responde 422 QUANTITY_ALREADY_ZERO', async (_name, number, action) => {
    const before = await rowsOf(number);

    const response = await act(users.collector, number, action);

    expect([response.status, response.body.error]).toEqual([422, 'QUANTITY_ALREADY_ZERO']);
    expect(await rowsOf(number)).toEqual(before);
  });

  it('CA5: sem login responde 401', async () => {
    const response = await request(app).post(`${BASE}/${cardOf(44)}/remove`);

    expect(response.status).toBe(401);
  });

  it('CA5: quem não tem o álbum recebe 404 e nenhuma coleção muda', async () => {
    const before = await rowsOf(44);

    const response = await act(users.outsider, 44, 'remove');

    expect([response.status, response.body.error]).toEqual([404, 'COLLECTION_CARD_NOT_FOUND']);
    expect(await rowsOf(44)).toEqual(before);
  });

  it('R1: o ADMIN recebe 403 (L1)', async () => {
    const response = await act(users.admin, 44, 'decrement');

    expect(response.status).toBe(403);
  });
});
