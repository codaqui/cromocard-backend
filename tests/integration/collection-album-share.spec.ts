import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import type { CollectionCardStatus, UserRole, UserStatus } from '@/generated/prisma/enums';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

const app = createApp();
const SUFFIX = crypto.randomUUID().slice(0, 8);
const MARKER = `compartilhar-${SUFFIX}`;
const OWN = '/api/v1/collections/me/albums';
const SHARED = '/api/v1/collections/shared';
const PUBLISHED_CARDS = 54;

interface TestUser {
  id: string;
  role: UserRole;
  username: string;
}

interface ShareBody {
  data: {
    counts: Record<string, number>;
    highlights: { number: string; averagePrice: string }[];
    missingCards: { number: string }[] | null;
    updatedAt: string;
    [field: string]: unknown;
  };
  error?: string;
}

const users: Record<'owner' | 'neighbor' | 'suspended' | 'admin', TestUser> = {} as never;
const albums: Record<'copa' | 'outside', string> = {} as never;
const cardIdByNumber = new Map<number, string>();

const bearer = ({ id, role }: TestUser) => `Bearer ${signAccessToken({ id, role })}`;
const getOwn = (path: string, user: TestUser) =>
  request(app).get(`${OWN}${path}`).set('Authorization', bearer(user));
const patchOwn = (path: string, user: TestUser, body: object) =>
  request(app).patch(`${OWN}${path}`).set('Authorization', bearer(user)).send(body);
const getShared = (path: string) => request(app).get(`${SHARED}${path}`);
const bodyOf = (response: request.Response) => response.body as ShareBody;
const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index);
const cardOf = (number: number) => cardIdByNumber.get(number)!;

async function createUser(key: string, role: UserRole, status: UserStatus = 'ACTIVE') {
  const username = `${key}${SUFFIX}`;
  const user = await prisma.user.create({
    data: {
      name: `${key} ${MARKER}`,
      email: `${MARKER}-${key}@cromocard.dev`,
      role,
      status,
      username,
    },
    select: { id: true, role: true },
  });
  return { ...user, username };
}

async function createCatalog() {
  const createAlbum = (title: string) =>
    prisma.album.create({ data: { title: `${MARKER} ${title}`, totalCards: PUBLISHED_CARDS } });
  albums.copa = (await createAlbum('Copa do Mundo 2026')).id;
  albums.outside = (await createAlbum('Fora da coleção')).id;
  for (const number of range(1, PUBLISHED_CARDS)) {
    const card = await prisma.card.create({
      data: {
        name: `${MARKER} Carta ${String(number)}`,
        number: String(number),
        albumId: albums.copa,
      },
    });
    cardIdByNumber.set(number, card.id);
  }
}

async function addCollection(user: TestUser, isPublic: boolean) {
  const { id } = await prisma.collection.create({ data: { userId: user.id, isPublic } });
  await prisma.userAlbum.create({ data: { collectionId: id, albumId: albums.copa } });
  return id;
}

type Mark = [number: number, status: CollectionCardStatus, quantity: number];

const ownerMarks: Mark[] = [
  ...range(1, 37).map((number): Mark => [number, 'OWNED', 1]),
  [44, 'OWNED', 1],
  ...range(38, 43).map((number): Mark => [number, 'DUPLICATE', 2]),
  [45, 'MISSING', 1],
];

async function markOwnerCards(collectionId: string) {
  await prisma.collectionCard.createMany({
    data: ownerMarks.map(([number, status, quantity]) => ({
      collectionId,
      cardId: cardOf(number),
      status,
      quantity,
    })),
  });
}

async function addSales(sales: [number: number, price: number, days: number][]) {
  await prisma.priceHistory.createMany({
    data: sales.map(([number, price, days]) => ({
      cardId: cardOf(number),
      price,
      referenceDate: daysAgo(days),
      source: 'SALE',
    })),
  });
}

beforeAll(async () => {
  users.owner = await createUser('dono', 'CUSTOMER');
  users.neighbor = await createUser('vizinho', 'SELLER');
  users.suspended = await createUser('suspenso', 'CUSTOMER', 'SUSPENDED');
  users.admin = await createUser('admin', 'ADMIN');
  await createCatalog();
  await markOwnerCards(await addCollection(users.owner, true));
  await addCollection(users.neighbor, false);
  await addCollection(users.suspended, true);
  await addSales([
    [1, 10, 5],
    [2, 50, 5],
    [3, 30, 5],
    [4, 20, 5],
    [10, 30, 5],
    [5, 999, 40],
  ]);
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

describe('GET /api/v1/collections/me/albums/:albumId/share', () => {
  it('CA1: devolve o cartão de 44 de 54 com o nome de usuário, as repetidas e a opção ligada', async () => {
    const response = await getOwn(`/${albums.copa}/share`, users.owner);

    expect(response.status).toBe(200);
    expect(bodyOf(response).data).toMatchObject({
      albumId: albums.copa,
      title: `${MARKER} Copa do Mundo 2026`,
      totalCards: PUBLISHED_CARDS,
      username: users.owner.username,
      counts: { all: 54, owned: 44, missing: 10, duplicateCards: 6, extraCopies: 6 },
      estimatedValue: '140.00',
      collectionPublic: true,
      showMissingOnShare: true,
    });
    expect(Number.isNaN(Date.parse(bodyOf(response).data.updatedAt))).toBe(false);
  });

  it('CA15: os destaques são as três de maior média; o empate vai pelo número e a venda antiga fica fora', async () => {
    const response = await getOwn(`/${albums.copa}/share`, users.owner);

    const highlights = bodyOf(response).data.highlights;
    expect(highlights.map(({ number, averagePrice }) => [number, averagePrice])).toEqual([
      ['2', '50.00'],
      ['3', '30.00'],
      ['10', '30.00'],
    ]);
  });

  it('CA13: devolve a coleção privada para o modal desabilitar o link', async () => {
    const response = await getOwn(`/${albums.copa}/share`, users.neighbor);

    expect(bodyOf(response).data).toMatchObject({ collectionPublic: false, highlights: [] });
  });

  it('CA9: sem login responde 401 e o ADMIN recebe 403', async () => {
    const anonymous = await request(app).get(`${OWN}/${albums.copa}/share`);
    const admin = await getOwn(`/${albums.copa}/share`, users.admin);

    expect(anonymous.status).toBe(401);
    expect(admin.status).toBe(403);
  });

  it('CA9: álbum fora da coleção responde 404 COLLECTION_ALBUM_NOT_FOUND', async () => {
    const response = await getOwn(`/${albums.outside}/share`, users.owner);

    expect(response.status).toBe(404);
    expect(bodyOf(response).error).toBe('COLLECTION_ALBUM_NOT_FOUND');
  });

  it('R1: álbum fora do formato uuid responde 400', async () => {
    const response = await getOwn('/copa/share', users.owner);

    expect(response.status).toBe(400);
    expect(bodyOf(response).error).toBe('VALIDATION_ERROR');
  });
});

describe('GET /api/v1/collections/shared/:username/albums/:albumId', () => {
  it('CA6: sem login, com a opção ligada, mostra o progresso e todas as faltantes pela ordem do número', async () => {
    const response = await getShared(`/${users.owner.username}/albums/${albums.copa}`);

    expect(response.status).toBe(200);
    const { data } = bodyOf(response);
    expect(data).toMatchObject({ username: users.owner.username, estimatedValue: '140.00' });
    expect(data.missingCards?.map(({ number }) => number)).toEqual(range(45, 54).map(String));
    expect(data).not.toHaveProperty('collectionPublic');
    expect(data).not.toHaveProperty('showMissingOnShare');
  });

  it('R9: aceita o nome de usuário com @ e em maiúsculas', async () => {
    const response = await getShared(
      `/@${users.owner.username.toUpperCase()}/albums/${albums.copa}`,
    );

    expect(response.status).toBe(200);
  });

  it('CA13: com a coleção privada, responde 404 SHARED_ALBUM_NOT_FOUND', async () => {
    const response = await getShared(`/${users.neighbor.username}/albums/${albums.copa}`);

    expect(response.status).toBe(404);
    expect(bodyOf(response).error).toBe('SHARED_ALBUM_NOT_FOUND');
  });

  it('L12: com o dono suspenso, responde 404 SHARED_ALBUM_NOT_FOUND', async () => {
    const response = await getShared(`/${users.suspended.username}/albums/${albums.copa}`);

    expect(response.status).toBe(404);
    expect(bodyOf(response).error).toBe('SHARED_ALBUM_NOT_FOUND');
  });

  it('R16: usuário inexistente ou álbum fora da coleção dele responde 404', async () => {
    const unknown = await getShared(`/ninguem${SUFFIX}/albums/${albums.copa}`);
    const outside = await getShared(`/${users.owner.username}/albums/${albums.outside}`);

    expect([unknown.status, outside.status]).toEqual([404, 404]);
  });

  it('R9: nome de usuário fora do formato responde 400', async () => {
    const response = await getShared(`/x/albums/${albums.copa}`);

    expect(response.status).toBe(400);
  });
});

describe('PATCH /api/v1/collections/me/albums/:albumId/share', () => {
  it('CA7: desligar a opção grava sem botão de salvar e continua desligada ao abrir de novo', async () => {
    const before = await getOwn(`/${albums.copa}/share`, users.owner);

    const saved = await patchOwn(`/${albums.copa}/share`, users.owner, {
      showMissingOnShare: false,
    });
    const reopened = await getOwn(`/${albums.copa}/share`, users.owner);

    expect(saved.status).toBe(200);
    expect(bodyOf(saved).data.showMissingOnShare).toBe(false);
    expect(bodyOf(reopened).data.showMissingOnShare).toBe(false);
    expect(Date.parse(bodyOf(saved).data.updatedAt)).toBeGreaterThan(
      Date.parse(bodyOf(before).data.updatedAt),
    );
  });

  it('CA14: com a opção desligada, quem abre o link vê só o progresso', async () => {
    const response = await getShared(`/${users.owner.username}/albums/${albums.copa}`);

    expect(response.status).toBe(200);
    expect(bodyOf(response).data.missingCards).toBeNull();
  });

  it('VALIDATION_ERROR: recusa o corpo sem booleano ou com campo a mais', async () => {
    const missing = await patchOwn(`/${albums.copa}/share`, users.owner, {});
    const extra = await patchOwn(`/${albums.copa}/share`, users.owner, {
      showMissingOnShare: true,
      isPublic: true,
    });

    expect([missing.status, extra.status]).toEqual([400, 400]);
  });

  it('CA9: o álbum de fora da coleção responde 404 e não muda a opção de ninguém', async () => {
    const response = await patchOwn(`/${albums.outside}/share`, users.owner, {
      showMissingOnShare: true,
    });

    expect(response.status).toBe(404);
    expect(bodyOf(response).error).toBe('COLLECTION_ALBUM_NOT_FOUND');
  });
});
