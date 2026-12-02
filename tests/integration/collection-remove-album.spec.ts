import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import type { CollectionCardStatus, UserRole } from '@/generated/prisma/enums';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

const app = createApp();
const MARKER = `remover-${crypto.randomUUID().slice(0, 8)}`;
const ALBUMS = '/api/v1/collections/me/albums';
const SUMMARY = '/api/v1/collections/me/summary';

interface TestUser {
  id: string;
  role: UserRole;
}

interface AlbumItem {
  albumId: string;
  title: string;
  ownedCards: number;
  missingCards: number;
  extraCopies: number;
  progressPercentage: number;
}

interface Summary {
  activeAlbums: number;
  cards: { total: number; owned: number; extraCopies: number };
}

type Mark = [card: string, status: CollectionCardStatus, quantity: number];

let collector: TestUser;
let other: TestUser;
let admin: TestUser;
let collectorCollection: string;
let otherCollection: string;
const albumIds: Record<string, string> = {};
const cardIds: Record<string, string> = {};

const bearer = ({ id, role }: TestUser) => `Bearer ${signAccessToken({ id, role })}`;
const remove = (album: string, user: TestUser) =>
  request(app).delete(`${ALBUMS}/${albumIds[album]}`).set('Authorization', bearer(user));
const errorOf = (response: request.Response) => (response.body as { error: string }).error;

async function albumsOf(user: TestUser) {
  const response = await request(app).get(ALBUMS).set('Authorization', bearer(user));
  return (response.body as { data: AlbumItem[] }).data;
}

async function summaryOf(user: TestUser) {
  const response = await request(app).get(SUMMARY).set('Authorization', bearer(user));
  return (response.body as { data: Summary }).data;
}

async function createUser(name: string, role: UserRole): Promise<TestUser> {
  const email = `${MARKER}-${crypto.randomUUID().slice(0, 6)}@cromocard.dev`;
  return prisma.user.create({
    data: { name: `${name} ${MARKER}`, email, role },
    select: { id: true, role: true },
  });
}

async function createAlbum(title: string, totalCards: number, cards: string[]) {
  const album = await prisma.album.create({ data: { title: `${MARKER} ${title}`, totalCards } });
  albumIds[title] = album.id;
  for (const [index, name] of cards.entries()) {
    const card = await prisma.card.create({
      data: { name: `${MARKER} ${name}`, number: String(index + 1), albumId: album.id },
    });
    cardIds[name] = card.id;
  }
}

async function createDraftCard(album: string, name: string) {
  const card = await prisma.card.create({
    data: { name: `${MARKER} ${name}`, number: '99', albumId: albumIds[album], status: 'DRAFT' },
  });
  cardIds[name] = card.id;
}

async function addAlbums(user: TestUser, albums: [string, number, boolean?][]) {
  const { id } = await prisma.collection.create({ data: { userId: user.id } });
  await prisma.userAlbum.createMany({
    data: albums.map(([title, progress, removed]) => ({
      collectionId: id,
      albumId: albumIds[title]!,
      progressPercentage: progress,
      deletedAt: removed ? new Date() : null,
    })),
  });
  return id;
}

async function markCards(collectionId: string, marks: Mark[]) {
  await prisma.collectionCard.createMany({
    data: marks.map(([card, status, quantity]) => ({
      collectionId,
      cardId: cardIds[card]!,
      status,
      quantity,
    })),
  });
}

function marksOf(collectionId: string, cards: string[]) {
  return prisma.collectionCard.findMany({
    where: { collectionId, cardId: { in: cards.map((card) => cardIds[card]!) } },
    select: { deletedAt: true },
  });
}

function linkOf(collectionId: string, album: string) {
  return prisma.userAlbum.findUniqueOrThrow({
    where: { collectionId_albumId: { collectionId, albumId: albumIds[album]! } },
    select: { deletedAt: true, progressPercentage: true },
  });
}

beforeAll(async () => {
  collector = await createUser('Elisa Cartas', 'CUSTOMER');
  other = await createUser('Lucas Lima', 'SELLER');
  admin = await createUser('Admin', 'ADMIN');
  await createAlbum('Copa do Mundo', 54, ['Messi', 'Neymar']);
  await createDraftCard('Copa do Mundo', 'Rascunho');
  await createAlbum('Pokémon', 10, ['Pikachu']);
  await createAlbum('Só do Lucas', 20, []);
  await createAlbum('Removido', 30, []);
  collectorCollection = await addAlbums(collector, [
    ['Copa do Mundo', 66.67],
    ['Pokémon', 100],
    ['Removido', 50, true],
  ]);
  await markCards(collectorCollection, [
    ['Messi', 'OWNED', 1],
    ['Neymar', 'DUPLICATE', 3],
    ['Rascunho', 'OWNED', 1],
    ['Pikachu', 'OWNED', 1],
  ]);
  otherCollection = await addAlbums(other, [
    ['Copa do Mundo', 50],
    ['Só do Lucas', 0],
  ]);
  await markCards(otherCollection, [['Messi', 'OWNED', 1]]);
});

afterAll(async () => {
  const userIds = [collector, other, admin].map(({ id }) => id);
  const ofUsers = { collection: { userId: { in: userIds } } };
  await prisma.collectionCard.deleteMany({ where: ofUsers });
  await prisma.userAlbum.deleteMany({ where: ofUsers });
  await prisma.collection.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.card.deleteMany({ where: { name: { startsWith: MARKER } } });
  await prisma.album.deleteMany({ where: { title: { startsWith: MARKER } } });
  await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
});

describe('DELETE /api/v1/collections/me/albums/:albumId', () => {
  it('CA5: sem token responde 401, o administrador recebe 403 e o id sem uuid, 400', async () => {
    const anonymous = await request(app).delete(`${ALBUMS}/${albumIds['Pokémon']}`);
    const asAdmin = await remove('Pokémon', admin);
    const invalid = await request(app)
      .delete(`${ALBUMS}/copa`)
      .set('Authorization', bearer(collector));

    expect([anonymous.status, asAdmin.status, invalid.status]).toEqual([401, 403, 400]);
    expect(errorOf(invalid)).toBe('VALIDATION_ERROR');
  });

  it('CA5: o álbum que só está na coleção de outro cliente responde 404 e não muda nada', async () => {
    const response = await remove('Só do Lucas', collector);

    expect(response.status).toBe(404);
    expect(errorOf(response)).toBe('COLLECTION_ALBUM_NOT_FOUND');
    expect((await linkOf(otherCollection, 'Só do Lucas')).deletedAt).toBeNull();
  });

  it('CA5: o álbum já removido da coleção responde 404', async () => {
    const response = await remove('Removido', collector);

    expect(response.status).toBe(404);
    expect(errorOf(response)).toBe('COLLECTION_ALBUM_NOT_FOUND');
  });

  it('CA2 e CA11: responde 204 e o álbum sai da lista e do resumo da coleção', async () => {
    const before = await summaryOf(collector);

    const response = await remove('Copa do Mundo', collector);

    expect(response.status).toBe(204);
    expect(response.body).toEqual({});
    expect((await albumsOf(collector)).map(({ title }) => title)).toEqual([`${MARKER} Pokémon`]);
    expect(before).toMatchObject({ activeAlbums: 2, cards: { total: 64, owned: 3 } });
    expect(await summaryOf(collector)).toMatchObject({
      activeAlbums: 1,
      cards: { total: 10, owned: 1, extraCopies: 0 },
    });
  });

  it('CA2: o vínculo e as marcações do álbum ficam com deleted_at, e o álbum continua no catálogo', async () => {
    const link = await linkOf(collectorCollection, 'Copa do Mundo');
    const marks = await marksOf(collectorCollection, ['Messi', 'Neymar', 'Rascunho']);
    const album = await prisma.album.findUniqueOrThrow({
      where: { id: albumIds['Copa do Mundo']! },
    });

    expect(link.deletedAt).toBeInstanceOf(Date);
    expect(link.progressPercentage.toNumber()).toBe(0);
    expect(marks).toHaveLength(3);
    marks.forEach(({ deletedAt }) => expect(deletedAt).toBeInstanceOf(Date));
    expect(album.deletedAt).toBeNull();
  });

  it('CA3: as marcações do outro álbum e as do mesmo álbum na coleção de outro cliente não mudam', async () => {
    const [pikachu] = await marksOf(collectorCollection, ['Pikachu']);
    const [othersMessi] = await marksOf(otherCollection, ['Messi']);

    expect(pikachu?.deletedAt).toBeNull();
    expect(othersMessi?.deletedAt).toBeNull();
    expect((await linkOf(otherCollection, 'Copa do Mundo')).deletedAt).toBeNull();
    expect((await albumsOf(other)).map(({ ownedCards }) => ownedCards)).toContain(1);
  });

  it('CA5: remover de novo o mesmo álbum responde 404', async () => {
    const response = await remove('Copa do Mundo', collector);

    expect(response.status).toBe(404);
    expect(errorOf(response)).toBe('COLLECTION_ALBUM_NOT_FOUND');
  });

  it('CA9: restaurar o vínculo removido devolve o álbum com 0% e todas as cartas faltando', async () => {
    await prisma.userAlbum.update({
      where: {
        collectionId_albumId: {
          collectionId: collectorCollection,
          albumId: albumIds['Copa do Mundo']!,
        },
      },
      data: { deletedAt: null },
    });

    const copa = (await albumsOf(collector)).find(
      ({ albumId }) => albumId === albumIds['Copa do Mundo'],
    );

    expect(copa).toMatchObject({
      progressPercentage: 0,
      ownedCards: 0,
      missingCards: 54,
      extraCopies: 0,
    });
  });
});
