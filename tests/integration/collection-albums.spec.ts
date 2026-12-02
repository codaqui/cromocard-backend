import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import type { CollectionCardStatus, PriceSource, UserRole } from '@/generated/prisma/enums';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

const app = createApp();
const MARKER = `albuns-${crypto.randomUUID().slice(0, 8)}`;
const ALBUMS = '/api/v1/collections/me/albums';
const SUMMARY = '/api/v1/collections/me/summary';
const DAY = 24 * 60 * 60 * 1000;

interface TestUser {
  id: string;
  role: UserRole;
}

interface AlbumItem {
  albumId: string;
  title: string;
  [field: string]: unknown;
}

type Mark = [card: string, status: CollectionCardStatus, quantity: number, daysAgo: number];
type Price = [card: string, price: number, source: PriceSource];

let collector: TestUser;
let other: TestUser;
let admin: TestUser;
let stranger: TestUser;
let categoryId: string;
const albumIds: Record<string, string> = {};
const cardIds: Record<string, string> = {};

const daysAgo = (days: number) => new Date(Date.now() - days * DAY);
const bearer = ({ id, role }: TestUser) => `Bearer ${signAccessToken({ id, role })}`;
const get = (path: string, user: TestUser) =>
  request(app).get(path).set('Authorization', bearer(user));
const titlesOf = (albums: AlbumItem[]) =>
  albums.map(({ title }) => title.replace(`${MARKER} `, ''));

async function albumsOf(user: TestUser, query = '') {
  const response = await get(ALBUMS + query, user);
  return { status: response.status, albums: (response.body as { data: AlbumItem[] }).data };
}

async function createUser(name: string, role: UserRole): Promise<TestUser> {
  const email = `${MARKER}-${crypto.randomUUID().slice(0, 6)}@cromocard.dev`;
  return prisma.user.create({
    data: { name: `${name} ${MARKER}`, email, role },
    select: { id: true, role: true },
  });
}

async function createAlbum(title: string, totalCards: number, description: string | null) {
  const album = await prisma.album.create({
    data: {
      title: `${MARKER} ${title}`,
      totalCards,
      categoryId,
      publisher: 'Panini',
      description,
      year: 2026,
    },
  });
  albumIds[title] = album.id;
}

async function createCards(album: string, names: string[]) {
  for (const [index, name] of names.entries()) {
    const card = await prisma.card.create({
      data: { name: `${MARKER} ${name}`, number: String(index + 1), albumId: albumIds[album] },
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

async function addAlbums(user: TestUser, albums: [string, number, number, boolean?][]) {
  const { id } = await prisma.collection.create({ data: { userId: user.id } });
  await prisma.userAlbum.createMany({
    data: albums.map(([title, progress, addedDaysAgo, removed]) => ({
      collectionId: id,
      albumId: albumIds[title]!,
      progressPercentage: progress,
      createdAt: daysAgo(addedDaysAgo),
      deletedAt: removed ? new Date() : null,
    })),
  });
  return id;
}

async function markCards(collectionId: string, marks: Mark[]) {
  await prisma.collectionCard.createMany({
    data: marks.map(([card, status, quantity, markedDaysAgo]) => ({
      collectionId,
      cardId: cardIds[card]!,
      status,
      quantity,
      updatedAt: daysAgo(markedDaysAgo),
    })),
  });
}

async function addPrices(prices: Price[]) {
  await prisma.priceHistory.createMany({
    data: prices.map(([card, price, source]) => ({
      cardId: cardIds[card]!,
      price,
      source,
      referenceDate: daysAgo(5),
    })),
  });
}

beforeAll(async () => {
  collector = await createUser('Elisa Cartas', 'SELLER');
  other = await createUser('Lucas Lima', 'CUSTOMER');
  admin = await createUser('Admin', 'ADMIN');
  stranger = await createUser('Bruna Souza', 'CUSTOMER');
  categoryId = (await prisma.category.create({ data: { name: `${MARKER} Futebol` } })).id;
  await createAlbum('Copa do Mundo', 54, 'Edição Oficial FIFA');
  await createAlbum('Brasileirão', 40, null);
  await createAlbum('Álbum Antigo', 30, null);
  await createAlbum('Removido', 20, null);
  await createAlbum('Destinos Brilhantes', 120, null);
  await createCards('Copa do Mundo', ['Messi', 'Neymar', 'Vini', 'Alisson', 'Mbappé']);
  await createCards('Brasileirão', ['Hulk']);
  await createDraftCard('Brasileirão', 'Rascunho');
  const collectionId = await addAlbums(collector, [
    ['Copa do Mundo', 81.48, 1],
    ['Brasileirão', 81.48, 3],
    ['Álbum Antigo', 90, 9],
    ['Removido', 100, 2, true],
  ]);
  await markCards(collectionId, [
    ['Messi', 'OWNED', 1, 2],
    ['Neymar', 'DUPLICATE', 3, 3],
    ['Vini', 'OWNED', 1, 10],
    ['Alisson', 'MISSING', 0, 1],
    ['Hulk', 'OWNED', 1, 1],
    ['Rascunho', 'OWNED', 1, 20],
  ]);
  const otherCollectionId = await addAlbums(other, [['Copa do Mundo', 10, 1]]);
  await markCards(otherCollectionId, [['Mbappé', 'OWNED', 1, 1]]);
  await addAlbums(stranger, [['Destinos Brilhantes', 60, 1]]);
  await addPrices([
    ['Messi', 100, 'SALE'],
    ['Neymar', 50, 'SALE'],
    ['Messi', 900, 'LISTING'],
    ['Alisson', 400, 'SALE'],
    ['Mbappé', 70, 'SALE'],
    ['Rascunho', 300, 'SALE'],
  ]);
});

afterAll(async () => {
  const userIds = [collector, other, admin, stranger].map(({ id }) => id);
  const ofUsers = { collection: { userId: { in: userIds } } };
  await prisma.collectionCard.deleteMany({ where: ofUsers });
  await prisma.userAlbum.deleteMany({ where: ofUsers });
  await prisma.collection.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.priceHistory.deleteMany({ where: { card: { name: { startsWith: MARKER } } } });
  await prisma.card.deleteMany({ where: { name: { startsWith: MARKER } } });
  await prisma.album.deleteMany({ where: { title: { startsWith: MARKER } } });
  await prisma.category.deleteMany({ where: { name: { startsWith: MARKER } } });
  await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
});

describe('GET /api/v1/collections/me/albums', () => {
  it('CA1: devolve os álbuns da coleção com os campos do cartão', async () => {
    const { status, albums } = await albumsOf(collector);

    expect(status).toBe(200);
    expect(albums[0]).toEqual({
      albumId: albumIds['Copa do Mundo'],
      title: `${MARKER} Copa do Mundo`,
      coverUrl: null,
      publisher: 'Panini',
      description: 'Edição Oficial FIFA',
      year: 2026,
      category: { id: categoryId, name: `${MARKER} Futebol` },
      totalCards: 54,
      ownedCards: 3,
      missingCards: 51,
      extraCopies: 2,
      progressPercentage: 81.48,
      estimatedValue: '150.00',
    });
  });

  it('CA2: o álbum removido da coleção não aparece', async () => {
    const { albums } = await albumsOf(collector);

    expect(titlesOf(albums)).not.toContain('Removido');
    expect(albums).toHaveLength(3);
  });

  it('CA3 e CA15: o valor soma o preço médio de vendas das possuídas, sem anúncio nem faltante', async () => {
    const { albums } = await albumsOf(collector);

    expect(albums.map(({ estimatedValue }) => estimatedValue)).toEqual(['150.00', '0.00', '0.00']);
  });

  it('R5: a carta em rascunho no catálogo não entra no valor nem nas possuídas do álbum', async () => {
    const { albums } = await albumsOf(collector);

    expect(albums[1]).toEqual(
      expect.objectContaining({
        title: `${MARKER} Brasileirão`,
        ownedCards: 1,
        estimatedValue: '0.00',
      }),
    );
  });

  it('CA11: abre pelos mais recentes', async () => {
    const { albums } = await albumsOf(collector);

    expect(titlesOf(albums)).toEqual(['Copa do Mundo', 'Brasileirão', 'Álbum Antigo']);
  });

  it('CA11: "Maior progresso" começa pelo mais completo e desempata pelo nome', async () => {
    const { albums } = await albumsOf(collector, '?sort=progress');

    expect(titlesOf(albums)).toEqual(['Álbum Antigo', 'Brasileirão', 'Copa do Mundo']);
  });

  it('L19: "Nome" ordena sem diferenciar acentos', async () => {
    const { albums } = await albumsOf(collector, '?sort=name');

    expect(titlesOf(albums)).toEqual(['Álbum Antigo', 'Brasileirão', 'Copa do Mundo']);
  });

  it('R12: ordem fora da lista responde 400', async () => {
    const response = await get(`${ALBUMS}?sort=valor`, collector);

    expect(response.status).toBe(400);
    expect((response.body as { error: string }).error).toBe('VALIDATION_ERROR');
  });

  it('CA6: cada cliente vê só os álbuns e os valores da própria coleção', async () => {
    const { albums } = await albumsOf(other);

    expect(albums).toEqual([
      expect.objectContaining({
        title: `${MARKER} Copa do Mundo`,
        ownedCards: 1,
        estimatedValue: '70.00',
      }),
    ]);
  });

  it('CA6: sem token responde 401, e o administrador recebe 403', async () => {
    const anonymous = await request(app).get(ALBUMS);
    const asAdmin = await get(ALBUMS, admin);

    expect([anonymous.status, asAdmin.status]).toEqual([401, 403]);
  });
});

describe('GET /api/v1/collections/me/albums (CCD009)', () => {
  it('CA6: o álbum que só está na coleção de outro cliente não volta para a busca', async () => {
    const { albums } = await albumsOf(collector);
    const { albums: strangerAlbums } = await albumsOf(stranger);

    expect(titlesOf(albums)).not.toContain('Destinos Brilhantes');
    expect(titlesOf(strangerAlbums)).toEqual(['Destinos Brilhantes']);
  });

  it('CA6: sem login a lista que a busca filtra responde 401', async () => {
    const response = await request(app).get(ALBUMS);

    expect(response.status).toBe(401);
    expect((response.body as { error: string }).error).toBe('UNAUTHORIZED');
  });
});

describe('GET /api/v1/collections/me/summary (CCD008)', () => {
  it('CA10: conta as possuídas marcadas nos últimos 7 dias, sem a faltante e sem a de 10 dias', async () => {
    const response = await get(SUMMARY, collector);

    expect((response.body as { data: { ownedLast7Days: number } }).data.ownedLast7Days).toBe(3);
  });
});
