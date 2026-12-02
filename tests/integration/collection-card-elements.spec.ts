import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import type { CollectionCardStatus, UserRole } from '@/generated/prisma/enums';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

const app = createApp();
const LETTER_FOR_DIGIT = 'ghijklmnop';
const MARKER = `elementos-${crypto
  .randomUUID()
  .slice(0, 8)
  .replace(/\d/g, (digit) => LETTER_FOR_DIGIT.charAt(Number(digit)))}`;

interface TestUser {
  id: string;
  role: UserRole;
}

interface CardsBody {
  data: { name: string }[];
  meta: { total: number };
}

interface CardSeed {
  name: string;
  number: string;
  rarity: 'comum' | 'rara';
  language: 'pt' | 'en';
  status?: CollectionCardStatus;
}

const CARDS: CardSeed[] = [
  { name: 'Lionel Messi', number: '10', rarity: 'rara', language: 'pt', status: 'OWNED' },
  { name: 'Messi Escudo', number: '11', rarity: 'comum', language: 'pt', status: 'OWNED' },
  { name: 'Neymar Jr.', number: '7', rarity: 'rara', language: 'en', status: 'DUPLICATE' },
  { name: 'Alisson', number: '01', rarity: 'comum', language: 'en' },
];

let collector: TestUser;
let admin: TestUser;
const ids: Record<string, string> = {};

const bearer = ({ id, role }: TestUser) => `Bearer ${signAccessToken({ id, role })}`;
const cardsPath = (query: string) => `/api/v1/collections/me/albums/${ids.album}/cards?${query}`;
const get = (query: string, user: TestUser) =>
  request(app).get(cardsPath(query)).set('Authorization', bearer(user));
const names = (body: CardsBody) =>
  body.data.map(({ name }) => name.replace(`${MARKER} `, '')).sort();

async function createUser(name: string, role: UserRole): Promise<TestUser> {
  return prisma.user.create({
    data: { name: `${name} ${MARKER}`, email: `${MARKER}-${name}@cromocard.dev`, role },
    select: { id: true, role: true },
  });
}

async function createReferences() {
  const suffix = MARKER.slice(-8);
  ids.comum = (await prisma.rarity.create({ data: { name: `${MARKER} comum`, sortOrder: 90 } })).id;
  ids.rara = (await prisma.rarity.create({ data: { name: `${MARKER} rara`, sortOrder: 91 } })).id;
  ids.pt = (
    await prisma.language.create({ data: { name: `${MARKER} pt`, code: `p${suffix.slice(0, 4)}` } })
  ).id;
  ids.en = (
    await prisma.language.create({ data: { name: `${MARKER} en`, code: `e${suffix.slice(0, 4)}` } })
  ).id;
}

async function createAlbumWithCards() {
  const album = await prisma.album.create({
    data: { title: `${MARKER} Copa`, totalCards: CARDS.length },
  });
  ids.album = album.id;
  for (const seed of CARDS) {
    const card = await prisma.card.create({
      data: {
        name: `${MARKER} ${seed.name}`,
        number: seed.number,
        albumId: album.id,
        rarityId: ids[seed.rarity]!,
        languageId: ids[seed.language]!,
      },
    });
    ids[seed.name] = card.id;
  }
}

async function addCollection(user: TestUser) {
  const { id: collectionId } = await prisma.collection.create({ data: { userId: user.id } });
  await prisma.userAlbum.create({ data: { collectionId, albumId: ids.album! } });
  const marked = CARDS.filter(({ status }) => status);
  await prisma.collectionCard.createMany({
    data: marked.map(({ name, status }) => ({ collectionId, cardId: ids[name]!, status: status! })),
  });
}

beforeAll(async () => {
  collector = await createUser('colecionador', 'CUSTOMER');
  admin = await createUser('admin', 'ADMIN');
  await createReferences();
  await createAlbumWithCards();
  await addCollection(collector);
});

afterAll(async () => {
  const ofUser = { collection: { userId: collector.id } };
  await prisma.collectionCard.deleteMany({ where: ofUser });
  await prisma.userAlbum.deleteMany({ where: ofUser });
  await prisma.collection.deleteMany({ where: { userId: collector.id } });
  await prisma.card.deleteMany({ where: { name: { startsWith: MARKER } } });
  await prisma.album.deleteMany({ where: { title: { startsWith: MARKER } } });
  await prisma.rarity.deleteMany({ where: { name: { startsWith: MARKER } } });
  await prisma.language.deleteMany({ where: { name: { startsWith: MARKER } } });
  await prisma.user.deleteMany({ where: { id: { in: [collector.id, admin.id] } } });
});

describe('GET /api/v1/collections/me/albums/:albumId/cards com os elementos da carta', () => {
  it('CA1: a raridade "rara" com parte do nome "mess" traz só o Messi raro', async () => {
    const response = await get(`rarityId=${ids.rara}&q=mess`, collector);

    expect(response.status).toBe(200);
    expect(names(response.body as CardsBody)).toEqual(['Lionel Messi']);
  });

  it('R2: a busca acha pelo nome ou pelo número', async () => {
    const byName = await get('q=MESSI', collector);
    const byNumber = await get('q=11', collector);

    expect(names(byName.body as CardsBody)).toEqual(['Lionel Messi', 'Messi Escudo']);
    expect(names(byNumber.body as CardsBody)).toEqual(['Messi Escudo']);
  });

  it('CA8: o Nº exato ignora # e zeros à esquerda', async () => {
    const response = await get(`number=${encodeURIComponent('#07')}`, collector);

    expect(names(response.body as CardsBody)).toEqual(['Neymar Jr.']);
  });

  it('CA8: o Nº é exato e também ignora o zero à esquerda gravado na carta', async () => {
    const response = await get('number=1', collector);

    expect(names(response.body as CardsBody)).toEqual(['Alisson']);
  });

  it('CA8: o idioma traz só as cartas dele, faltantes inclusive', async () => {
    const response = await get(`languageId=${ids.en}`, collector);

    expect(names(response.body as CardsBody)).toEqual(['Alisson', 'Neymar Jr.']);
  });

  it('R4: os elementos combinam com a aba', async () => {
    const response = await get(`rarityId=${ids.rara}&status=DUPLICATE`, collector);

    expect(names(response.body as CardsBody)).toEqual(['Neymar Jr.']);
  });

  it('R5: sem carta com os elementos, a lista vem vazia', async () => {
    const response = await get(`q=pele&languageId=${ids.pt}`, collector);

    expect([response.status, (response.body as CardsBody).meta.total]).toEqual([200, 0]);
  });

  it('CA4: raridade malformada responde 400; uuid que não existe traz a lista vazia', async () => {
    const malformed = await get('rarityId=lendaria', collector);
    const unknown = await get(`rarityId=${crypto.randomUUID()}`, collector);

    expect([malformed.status, (malformed.body as { error: string }).error]).toEqual([
      400,
      'VALIDATION_ERROR',
    ]);
    expect((unknown.body as CardsBody).meta.total).toBe(0);
  });

  it('CA5: sem token responde 401 e o ADMIN recebe 403', async () => {
    const anonymous = await request(app).get(cardsPath('q=messi'));
    const asAdmin = await get('q=messi', admin);

    expect([anonymous.status, asAdmin.status]).toEqual([401, 403]);
  });
});
