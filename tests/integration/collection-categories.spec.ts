import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import type { CollectionCardStatus, UserRole } from '@/generated/prisma/enums';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

const app = createApp();
const MARKER = `selecao-${crypto.randomUUID().slice(0, 8)}`;
const CARDS = '/api/v1/collections/me/cards';
const CATEGORIES = '/api/v1/collections/me/categories';
const albumCards = (query: string) => `/api/v1/collections/me/albums/${ids.album}/cards?${query}`;

interface TestUser {
  id: string;
  role: UserRole;
}

interface CardsBody {
  data: { name: string }[];
  meta: { total: number };
}

interface OptionsBody {
  data: { name: string; ownedCount: number; parentCategoryId: string | null }[];
}

type CardSeed = [name: string, category: 'brasil' | 'flamengo' | 'argentina' | null];

let collector: TestUser;
let admin: TestUser;
let outsider: TestUser;
const ids: Record<string, string> = {};

const bearer = ({ id, role }: TestUser) => `Bearer ${signAccessToken({ id, role })}`;
const get = (path: string, user: TestUser) =>
  request(app).get(path).set('Authorization', bearer(user));
const names = (body: CardsBody) => body.data.map(({ name }) => name.replace(`${MARKER} `, ''));

async function createUser(name: string, role: UserRole): Promise<TestUser> {
  return prisma.user.create({
    data: { name: `${name} ${MARKER}`, email: `${MARKER}-${name}@cromocard.dev`, role },
    select: { id: true, role: true },
  });
}

async function createCategory(key: string, parentKey?: string) {
  const category = await prisma.category.create({
    data: { name: `${MARKER} ${key}`, parentCategoryId: parentKey ? ids[parentKey] : null },
  });
  ids[key] = category.id;
}

async function createCategories() {
  await createCategory('futebol');
  await createCategory('brasil', 'futebol');
  await createCategory('flamengo', 'brasil');
  await createCategory('argentina', 'futebol');
  await createCategory('uruguai', 'futebol');
}

async function createAlbumWithCards(cards: CardSeed[]) {
  const album = await prisma.album.create({
    data: { title: `${MARKER} Copa`, totalCards: cards.length, categoryId: ids.futebol! },
  });
  ids.album = album.id;
  for (const [index, [name, category]] of cards.entries()) {
    const card = await prisma.card.create({
      data: {
        name: `${MARKER} ${name}`,
        number: String(index + 1),
        albumId: album.id,
        categoryId: category ? ids[category]! : null,
      },
    });
    ids[name] = card.id;
  }
}

async function addCollection(user: TestUser, marks: [string, CollectionCardStatus][]) {
  const { id: collectionId } = await prisma.collection.create({ data: { userId: user.id } });
  await prisma.userAlbum.create({ data: { collectionId, albumId: ids.album! } });
  await prisma.collectionCard.createMany({
    data: marks.map(([name, status]) => ({ collectionId, cardId: ids[name]!, status })),
  });
}

beforeAll(async () => {
  collector = await createUser('colecionador', 'CUSTOMER');
  admin = await createUser('admin', 'ADMIN');
  outsider = await createUser('vendedor', 'SELLER');
  await createCategories();
  await createAlbumWithCards([
    ['Neymar', 'brasil'],
    ['Gabigol', 'flamengo'],
    ['Messi', 'argentina'],
    ['Di Maria', 'argentina'],
    ['Escudo', null],
  ]);
  await addCollection(collector, [
    ['Neymar', 'OWNED'],
    ['Gabigol', 'DUPLICATE'],
    ['Messi', 'MISSING'],
  ]);
  await prisma.collection.create({ data: { userId: outsider.id } });
});

afterAll(async () => {
  const userIds = [collector.id, admin.id, outsider.id];
  const ofUsers = { collection: { userId: { in: userIds } } };
  await prisma.collectionCard.deleteMany({ where: ofUsers });
  await prisma.userAlbum.deleteMany({ where: ofUsers });
  await prisma.collection.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.card.deleteMany({ where: { name: { startsWith: MARKER } } });
  await prisma.album.deleteMany({ where: { title: { startsWith: MARKER } } });
  await prisma.category.deleteMany({
    where: { name: { startsWith: MARKER }, parentCategoryId: { not: null } },
  });
  await prisma.category.deleteMany({ where: { name: { startsWith: MARKER } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
});

describe('GET /api/v1/collections/me/cards com categoryId', () => {
  it('CA1: a seleção Argentina traz só as cartas da Argentina, faltantes inclusive', async () => {
    const response = await get(
      `${CARDS}?albumId=${ids.album}&categoryId=${ids.argentina}`,
      collector,
    );

    expect(response.status).toBe(200);
    expect(names(response.body as CardsBody).sort()).toEqual(['Di Maria', 'Messi']);
  });

  it('CA2: a franquia Futebol traz as cartas dela e das seleções e times', async () => {
    const response = await get(`${CARDS}?categoryId=${ids.futebol}&pageSize=48`, collector);

    expect((response.body as CardsBody).meta.total).toBe(5);
  });

  it('R3: a seleção Brasil inclui o time Flamengo', async () => {
    const response = await get(`${CARDS}?categoryId=${ids.brasil}`, collector);

    expect(names(response.body as CardsBody).sort()).toEqual(['Gabigol', 'Neymar']);
  });

  it('CA3: o time sem cartas devolve a lista vazia', async () => {
    const response = await get(`${CARDS}?categoryId=${ids.uruguai}`, collector);

    expect(response.status).toBe(200);
    expect((response.body as CardsBody).meta.total).toBe(0);
  });

  it('R7: combina a seleção com a aba Possuo', async () => {
    const response = await get(`${CARDS}?categoryId=${ids.brasil}&status=OWNED`, collector);

    expect(names(response.body as CardsBody).sort()).toEqual(['Gabigol', 'Neymar']);
  });

  it('R4: álbum fora da coleção não traz cartas', async () => {
    const response = await get(`${CARDS}?albumId=${crypto.randomUUID()}`, collector);

    expect((response.body as CardsBody).meta.total).toBe(0);
  });
});

describe('GET /api/v1/collections/me/albums/:albumId/cards com categoryId', () => {
  it('CA1: no detalhe do álbum, a Argentina traz só as cartas dela, faltantes inclusive', async () => {
    const response = await get(albumCards(`categoryId=${ids.argentina}`), collector);

    expect(response.status).toBe(200);
    expect(names(response.body as CardsBody).sort()).toEqual(['Di Maria', 'Messi']);
  });

  it('R3: a seleção Brasil inclui o time Flamengo, com a aba Repetidas', async () => {
    const all = await get(albumCards(`categoryId=${ids.brasil}`), collector);
    const duplicates = await get(
      albumCards(`categoryId=${ids.brasil}&status=DUPLICATE`),
      collector,
    );

    expect(names(all.body as CardsBody).sort()).toEqual(['Gabigol', 'Neymar']);
    expect(names(duplicates.body as CardsBody)).toEqual(['Gabigol']);
  });

  it('CA2: a franquia do álbum traz as cartas sem seleção e as das subcategorias', async () => {
    const response = await get(albumCards(`categoryId=${ids.futebol}`), collector);

    expect((response.body as CardsBody).meta.total).toBe(5);
  });

  it('CA3: o time sem cartas no álbum devolve a lista vazia', async () => {
    const response = await get(albumCards(`categoryId=${ids.uruguai}`), collector);

    expect([response.status, (response.body as CardsBody).meta.total]).toEqual([200, 0]);
  });

  it('VALIDATION_ERROR: categoryId inválido responde 400', async () => {
    const response = await get(albumCards('categoryId=brasil'), collector);

    expect(response.status).toBe(400);
  });
});

describe('GET /api/v1/collections/me/categories', () => {
  it('R7: lista as seleções com cartas no álbum, com a quantidade possuída', async () => {
    const response = await get(`${CATEGORIES}?albumId=${ids.album}`, collector);

    expect(response.status).toBe(200);
    const options = (response.body as OptionsBody).data.map(({ name, ownedCount }) => [
      name.replace(`${MARKER} `, ''),
      ownedCount,
    ]);
    expect(options).toEqual([
      ['argentina', 0],
      ['brasil', 2],
      ['flamengo', 1],
    ]);
  });

  it('R1: o álbum de outra coleção responde 404 ALBUM_NOT_FOUND', async () => {
    const response = await get(`${CATEGORIES}?albumId=${ids.album}`, outsider);

    expect([response.status, (response.body as { error: string }).error]).toEqual([
      404,
      'ALBUM_NOT_FOUND',
    ]);
  });

  it('R1: sem albumId responde 400', async () => {
    const response = await get(CATEGORIES, collector);

    expect(response.status).toBe(400);
  });

  it('CA4: sem token responde 401 e o ADMIN recebe 403', async () => {
    const anonymous = await request(app).get(`${CATEGORIES}?albumId=${ids.album}`);
    const asAdmin = await get(`${CATEGORIES}?albumId=${ids.album}`, admin);
    const cardsAnonymous = await request(app).get(`${CARDS}?categoryId=${ids.brasil}`);

    expect([anonymous.status, asAdmin.status, cardsAnonymous.status]).toEqual([401, 403, 401]);
  });
});
