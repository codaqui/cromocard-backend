import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import type { CollectionCardStatus, UserRole } from '@/generated/prisma/enums';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

/** CCD035: resetar o progresso do álbum exclui logicamente as marcações das cartas dele e mantém o álbum na coleção. */
const app = createApp();
const MARKER = `reset-${crypto.randomUUID().slice(0, 8)}`;
const ALBUMS = '/api/v1/collections/me/albums';
const TOTAL_CARDS = 54;

interface TestUser {
  id: string;
  role: UserRole;
}

interface ResetBody {
  data: {
    albumId: string;
    resetCards: number;
    counts: Record<'all' | 'owned' | 'missing' | 'duplicateCards' | 'extraCopies', number>;
  };
  error?: string;
}

const users: Record<'collector' | 'neighbor' | 'admin', TestUser> = {} as never;
const albums: Record<'copa' | 'destinos' | 'onlyMissing' | 'outside', string> = {} as never;
const collections: Record<'collector' | 'neighbor', string> = {} as never;
const cardIds = new Map<string, string>();

const bearer = ({ id, role }: TestUser) => `Bearer ${signAccessToken({ id, role })}`;
const cardOf = (key: number | string) => cardIds.get(String(key))!;
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index);

async function resetAlbum(albumId: string, user?: TestUser) {
  const call = request(app).post(`${ALBUMS}/${albumId}/reset`);
  const response = user ? await call.set('Authorization', bearer(user)) : await call;
  return { status: response.status, body: response.body as ResetBody };
}

const markingsOf = (collectionId: string, albumId: string) =>
  prisma.collectionCard.findMany({ where: { collectionId, card: { albumId } } });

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
    data: albumIds.map((albumId) => ({ collectionId: id, albumId, progressPercentage: 50 })),
  });
  return id;
}

type Mark = [key: number | string, status: CollectionCardStatus, quantity: number];

async function mark(collectionId: string, marks: Mark[]) {
  await prisma.collectionCard.createMany({
    data: marks.map(([key, status, quantity]) => ({
      collectionId,
      cardId: cardOf(key),
      status,
      quantity,
    })),
  });
}

beforeAll(async () => {
  users.collector = await createUser('Colecionadora', 'CUSTOMER');
  users.neighbor = await createUser('Vizinho', 'SELLER');
  users.admin = await createUser('Admin', 'ADMIN');
  albums.copa = await createAlbum('Copa', TOTAL_CARDS, range(1, TOTAL_CARDS).map(String));
  albums.destinos = await createAlbum('Destinos', 2, ['destinos-1', 'destinos-2']);
  albums.onlyMissing = await createAlbum('Só faltas', 1, ['falta-1']);
  albums.outside = await createAlbum('Fora da coleção', 1, ['fora-1']);
  collections.collector = await addCollection(users.collector, [
    albums.copa,
    albums.destinos,
    albums.onlyMissing,
  ]);
  collections.neighbor = await addCollection(users.neighbor, [albums.copa]);
  await mark(collections.collector, [
    ...range(1, 43).map((key): Mark => [key, 'OWNED', 1]),
    [44, 'DUPLICATE', 3],
    [45, 'MISSING', 1],
    ['destinos-1', 'OWNED', 1],
    ['falta-1', 'MISSING', 1],
  ]);
  await mark(collections.neighbor, [[1, 'OWNED', 1]]);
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

describe('POST /api/v1/collections/me/albums/:albumId/reset', () => {
  it('CA1: exclui logicamente as 45 marcações da Copa, zera o progresso e devolve as contagens zeradas', async () => {
    const { status, body } = await resetAlbum(albums.copa, users.collector);

    expect(status).toBe(200);
    expect(body.data).toEqual({
      albumId: albums.copa,
      resetCards: 45,
      counts: { all: 54, owned: 0, missing: 54, duplicateCards: 0, extraCopies: 0 },
    });
    const markings = await markingsOf(collections.collector, albums.copa);
    expect(markings).toHaveLength(45);
    expect(markings.every(({ deletedAt }) => deletedAt !== null)).toBe(true);
  });

  it('CA2: o álbum continua na coleção, em 0%, e as marcações de outro álbum e de outro cliente não mudam', async () => {
    const userAlbum = await prisma.userAlbum.findUniqueOrThrow({
      where: {
        collectionId_albumId: { collectionId: collections.collector, albumId: albums.copa },
      },
    });
    expect([userAlbum.deletedAt, userAlbum.progressPercentage.toNumber()]).toEqual([null, 0]);
    expect(await markingsOf(collections.collector, albums.destinos)).toMatchObject([
      { deletedAt: null },
    ]);
    expect(await markingsOf(collections.neighbor, albums.copa)).toMatchObject([
      { deletedAt: null },
    ]);
    const detail = await request(app)
      .get(`${ALBUMS}/${albums.copa}`)
      .set('Authorization', bearer(users.collector));
    expect([detail.status, (detail.body as ResetBody).data.counts.owned]).toEqual([200, 0]);
  });

  it('CA5 e CA9: "Possuo" na carta que tinha 3 unidades restaura a mesma linha com 1 e o progresso sobe', async () => {
    const [before] = await prisma.collectionCard.findMany({
      where: { collectionId: collections.collector, cardId: cardOf(44) },
    });

    const response = await request(app)
      .patch(`/api/v1/collections/me/cards/${cardOf(44)}`)
      .set('Authorization', bearer(users.collector))
      .send({ status: 'OWNED' });

    expect(response.status).toBe(200);
    expect(
      await prisma.collectionCard.findMany({
        where: { collectionId: collections.collector, cardId: cardOf(44) },
      }),
    ).toMatchObject([{ id: before!.id, status: 'OWNED', quantity: 1, deletedAt: null }]);
    expect(
      (response.body as { data: { album: { counts: { owned: number } } } }).data.album.counts.owned,
    ).toBe(1);
  });

  it('CA8: álbum só com a falta marcada responde 422 ALBUM_HAS_NO_MARKINGS e nada muda', async () => {
    const { status, body } = await resetAlbum(albums.onlyMissing, users.collector);

    expect([status, body.error]).toEqual([422, 'ALBUM_HAS_NO_MARKINGS']);
    expect(await markingsOf(collections.collector, albums.onlyMissing)).toMatchObject([
      { status: 'MISSING', deletedAt: null },
    ]);
  });

  it('CA4: sem login responde 401', async () => {
    expect((await resetAlbum(albums.copa)).status).toBe(401);
  });

  it('CA4: álbum fora da coleção do cliente responde 404 COLLECTION_ALBUM_NOT_FOUND', async () => {
    const { status, body } = await resetAlbum(albums.outside, users.collector);

    expect([status, body.error]).toEqual([404, 'COLLECTION_ALBUM_NOT_FOUND']);
  });

  it('R1: o ADMIN recebe 403 (L4) e o álbum que não é uuid, 400', async () => {
    expect((await resetAlbum(albums.copa, users.admin)).status).toBe(403);
    const invalid = await resetAlbum('copa', users.collector);
    expect([invalid.status, invalid.body.error]).toEqual([400, 'VALIDATION_ERROR']);
  });
});
