import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import type { CollectionCardStatus, UserRole } from '@/generated/prisma/enums';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

const app = createApp();
const MARKER = `adicionar-${crypto.randomUUID().slice(0, 8)}`;
const BASE = '/api/v1/collections/me/cards';
const REMOVED_AT = new Date('2026-11-30T12:00:00Z');

interface TestUser {
  id: string;
  role: UserRole;
}

interface Holding {
  cardId: string;
  status: CollectionCardStatus;
  quantity: number;
}

interface AddedBody {
  data: {
    card: Holding;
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
    } | null;
  };
  error?: string;
}

const users: Record<'collector' | 'newcomer' | 'admin', TestUser> = {} as never;
const cards = new Map<string, string>();
const albums = { copa2026: '', copa2022: '', removed: '' };
let collectorCollectionId: string;

const bearer = ({ id, role }: TestUser) => `Bearer ${signAccessToken({ id, role })}`;
const cardOf = (key: number | string) => cards.get(String(key))!;
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index);

async function addCard(user: TestUser, cardId: string, quantity?: unknown) {
  const response = await request(app)
    .post(BASE)
    .set('Authorization', bearer(user))
    .send({ cardId, quantity });
  return { status: response.status, body: response.body as AddedBody };
}

const rowsOf = (collectionId: string, cardId: string) =>
  prisma.collectionCard.findMany({ where: { collectionId, cardId } });

const userAlbumOf = (albumId: string) =>
  prisma.userAlbum.findUniqueOrThrow({
    where: { collectionId_albumId: { collectionId: collectorCollectionId, albumId } },
  });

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

const createAlbum = async (title: string, totalCards: number, data: object = {}) =>
  (await prisma.album.create({ data: { title: `${MARKER} ${title}`, totalCards, ...data } })).id;

async function createCatalog() {
  albums.copa2026 = await createAlbum('Copa do Mundo 2026', 54);
  albums.copa2022 = await createAlbum('Copa do Mundo 2022', 64);
  albums.removed = await createAlbum('Removido pela CCD011', 2);
  const inactive = await createAlbum('Inativo', 1, { status: 'INACTIVE' });
  const deleted = await createAlbum('Excluído', 1, { deletedAt: REMOVED_AT });
  for (const number of range(1, 54)) await createCard(String(number), albums.copa2026);
  for (const key of ['2022-21', '2022-22', '2022-23']) await createCard(key, albums.copa2022);
  await createCard('removida-1', albums.removed);
  await createCard('removida-2', albums.removed);
  await createCard('rascunho', albums.copa2026, { status: 'DRAFT' });
  await createCard('excluida', albums.copa2026, { deletedAt: REMOVED_AT });
  await createCard('album-inativo', inactive);
  await createCard('album-excluido', deleted);
  await createCard('avulsa', null);
}

type Mark = [
  key: number | string,
  status: CollectionCardStatus,
  quantity: number,
  deleted?: boolean,
];

const collectorMarks: Mark[] = [
  ...range(1, 43).map((number): Mark => [number, 'OWNED', 1]),
  [44, 'MISSING', 0],
  [45, 'DUPLICATE', 3, true],
  [53, 'MISSING', 0],
  ['removida-1', 'OWNED', 1, true],
  ['removida-2', 'DUPLICATE', 2, true],
];

async function createCollectorCollection() {
  const { id } = await prisma.collection.create({ data: { userId: users.collector.id } });
  collectorCollectionId = id;
  await prisma.userAlbum.createMany({
    data: [
      { collectionId: id, albumId: albums.copa2026, progressPercentage: 79.63 },
      { collectionId: id, albumId: albums.removed, deletedAt: REMOVED_AT },
    ],
  });
  await prisma.collectionCard.createMany({
    data: collectorMarks.map(([key, status, quantity, deleted]) => ({
      collectionId: id,
      cardId: cardOf(key),
      status,
      quantity,
      deletedAt: deleted ? REMOVED_AT : null,
    })),
  });
}

beforeAll(async () => {
  users.collector = await createUser('Colecionadora', 'CUSTOMER');
  users.newcomer = await createUser('Vendedor sem coleção', 'SELLER');
  users.admin = await createUser('Admin', 'ADMIN');
  await createCatalog();
  await createCollectorCollection();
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

describe('POST /collections/me/cards', () => {
  it('CA1: a carta fora da coleção entra como OWNED com 1 e o progresso passa de 79,63 a 81,48', async () => {
    const { status, body } = await addCard(users.collector, cardOf(50));

    expect(status).toBe(201);
    expect(body.data).toEqual({
      card: { cardId: cardOf(50), status: 'OWNED', quantity: 1 },
      album: {
        albumId: albums.copa2026,
        progressPercentage: 81.48,
        counts: { all: 54, owned: 44, missing: 10, duplicateCards: 0, extraCopies: 0 },
      },
    });
    expect(await rowsOf(collectorCollectionId, cardOf(50))).toMatchObject([
      { status: 'OWNED', quantity: 1, deletedAt: null },
    ]);
    expect((await userAlbumOf(albums.copa2026)).progressPercentage.toNumber()).toBe(81.48);
  });

  it('CA3: a carta já possuída responde 409, sem outra linha e com a quantidade 1', async () => {
    const { status, body } = await addCard(users.collector, cardOf(1));

    expect([status, body.error]).toEqual([409, 'CARD_ALREADY_IN_COLLECTION']);
    expect(await rowsOf(collectorCollectionId, cardOf(1))).toMatchObject([
      { status: 'OWNED', quantity: 1 },
    ]);
  });

  it('CA4: a carta excluída da coleção volta pela mesma linha, com 1 unidade', async () => {
    const [before] = await rowsOf(collectorCollectionId, cardOf(45));

    const { status, body } = await addCard(users.collector, cardOf(45));

    expect(status).toBe(201);
    expect(body.data.card).toEqual({ cardId: cardOf(45), status: 'OWNED', quantity: 1 });
    expect(await rowsOf(collectorCollectionId, cardOf(45))).toMatchObject([
      { id: before?.id, status: 'OWNED', quantity: 1, deletedAt: null },
    ]);
  });

  it('CA10: a carta faltante passa a OWNED com 1', async () => {
    const { status, body } = await addCard(users.collector, cardOf(44));

    expect(status).toBe(201);
    expect(body.data.card).toEqual({ cardId: cardOf(44), status: 'OWNED', quantity: 1 });
  });

  it.each([
    ['CA5: em rascunho', 'rascunho'],
    ['R7: excluída', 'excluida'],
    ['L9: de álbum inativo', 'album-inativo'],
    ['L9: de álbum excluído', 'album-excluido'],
  ])('%s responde 404 CARD_NOT_FOUND e nada é gravado', async (_name, key) => {
    const { status, body } = await addCard(users.collector, cardOf(key));

    expect([status, body.error]).toEqual([404, 'CARD_NOT_FOUND']);
    expect(await rowsOf(collectorCollectionId, cardOf(key))).toEqual([]);
  });

  it('R7: carta que não existe responde 404', async () => {
    const { status } = await addCard(users.collector, crypto.randomUUID());

    expect(status).toBe(404);
  });

  it('CA11: a carta da Copa do Mundo 2022 põe o álbum na coleção, que aparece no detalhe e no seletor', async () => {
    const { status, body } = await addCard(users.collector, cardOf('2022-21'));

    expect(status).toBe(201);
    expect(body.data.album).toEqual({
      albumId: albums.copa2022,
      progressPercentage: 1.56,
      counts: { all: 3, owned: 1, missing: 2, duplicateCards: 0, extraCopies: 0 },
    });
    const detail = await request(app)
      .get(`/api/v1/collections/me/albums/${albums.copa2022}`)
      .set('Authorization', bearer(users.collector));
    const switcher = (detail.body as { data: { collectionAlbums: { albumId: string }[] } }).data
      .collectionAlbums;
    expect(detail.status).toBe(200);
    expect(switcher.map(({ albumId }) => albumId)).toEqual(
      expect.arrayContaining([albums.copa2022, albums.copa2026]),
    );
  });

  it('R10: o álbum removido pela CCD011 volta só com a carta adicionada; a outra marcação continua excluída', async () => {
    const { status, body } = await addCard(users.collector, cardOf('removida-1'));

    expect(status).toBe(201);
    expect(body.data.album).toMatchObject({
      albumId: albums.removed,
      progressPercentage: 50,
      counts: { all: 2, owned: 1, missing: 1, duplicateCards: 0, extraCopies: 0 },
    });
    expect(await userAlbumOf(albums.removed)).toMatchObject({ deletedAt: null });
    expect(await rowsOf(collectorCollectionId, cardOf('removida-2'))).toMatchObject([
      { status: 'DUPLICATE', deletedAt: REMOVED_AT },
    ]);
  });

  it('R10: a carta avulsa entra sem álbum e sem progresso', async () => {
    const { status, body } = await addCard(users.collector, cardOf('avulsa'));

    expect(status).toBe(201);
    expect(body.data).toEqual({
      card: { cardId: cardOf('avulsa'), status: 'OWNED', quantity: 1 },
      album: null,
    });
  });

  it('R3: a primeira carta do vendedor cria a coleção dele com o álbum da carta', async () => {
    const { status, body } = await addCard(users.newcomer, cardOf(51));

    expect(status).toBe(201);
    expect(body.data.album?.counts).toEqual({
      all: 54,
      owned: 1,
      missing: 53,
      duplicateCards: 0,
      extraCopies: 0,
    });
    expect(await prisma.collection.count({ where: { userId: users.newcomer.id } })).toBe(1);
  });

  it('CA6: sem token responde 401, o ADMIN recebe 403 e a carta que não é uuid, 400', async () => {
    const anonymous = await request(app)
      .post(BASE)
      .send({ cardId: cardOf(52) });
    const admin = await addCard(users.admin, cardOf(52));
    const invalid = await addCard(users.collector, 'carta-52');

    expect([anonymous.status, admin.status, invalid.status]).toEqual([401, 403, 400]);
  });
});

describe('POST /collections/me/cards com a quantidade (CCD036)', () => {
  it('CA1: com 2 unidades a carta entra como DUPLICATE com 2', async () => {
    const { status, body } = await addCard(users.collector, cardOf(46), 2);

    expect(status).toBe(201);
    expect(body.data.card).toEqual({ cardId: cardOf(46), status: 'DUPLICATE', quantity: 2 });
    expect(await rowsOf(collectorCollectionId, cardOf(46))).toMatchObject([
      { status: 'DUPLICATE', quantity: 2, deletedAt: null },
    ]);
  });

  it('CA9: com 3 unidades a carta entra como DUPLICATE com 3 e conta como repetida no álbum', async () => {
    const { body } = await addCard(users.collector, cardOf(47), 3);

    expect(body.data.card).toEqual({ cardId: cardOf(47), status: 'DUPLICATE', quantity: 3 });
    expect(body.data.album?.counts.duplicateCards).toBe(2);
  });

  it('R10: a linha excluída volta com o status e a quantidade novos', async () => {
    const { status, body } = await addCard(users.collector, cardOf('removida-2'), 3);

    expect(status).toBe(201);
    expect(body.data.card).toEqual({
      cardId: cardOf('removida-2'),
      status: 'DUPLICATE',
      quantity: 3,
    });
  });

  it.each([0, -2, 1.5, 1000])(
    'CA5: a quantidade %o responde 400 VALIDATION_ERROR e nada é gravado',
    async (quantity) => {
      const { status, body } = await addCard(users.collector, cardOf(48), quantity);

      expect([status, body.error]).toEqual([400, 'VALIDATION_ERROR']);
      expect(await rowsOf(collectorCollectionId, cardOf(48))).toEqual([]);
    },
  );
});

describe('GET /collections/me/cards/:cardId', () => {
  const holdingOf = async (user: TestUser, cardId: string) => {
    const response = await request(app).get(`${BASE}/${cardId}`).set('Authorization', bearer(user));
    return { status: response.status, data: (response.body as { data: Holding }).data };
  };

  it('CA12: a carta já na coleção vem com o status e a quantidade', async () => {
    expect(await holdingOf(users.collector, cardOf(2))).toEqual({
      status: 200,
      data: { cardId: cardOf(2), status: 'OWNED', quantity: 1 },
    });
  });

  it('R12: a carta faltante e a de outro cliente vêm como MISSING com 0', async () => {
    const missing = await holdingOf(users.collector, cardOf(53));
    const othersCard = await holdingOf(users.newcomer, cardOf(2));

    expect([missing.data, othersCard.data]).toEqual([
      { cardId: cardOf(53), status: 'MISSING', quantity: 0 },
      { cardId: cardOf(2), status: 'MISSING', quantity: 0 },
    ]);
  });

  it('CA6: sem token responde 401 e o ADMIN recebe 403', async () => {
    const anonymous = await request(app).get(`${BASE}/${cardOf(2)}`);
    const admin = await holdingOf(users.admin, cardOf(2));

    expect([anonymous.status, admin.status]).toEqual([401, 403]);
  });
});

describe('GET /cards/search com a coleção de quem busca', () => {
  const inCollectionOf = async (key: number) => {
    const response = await request(app)
      .get('/api/v1/cards/search')
      .query({ q: `${MARKER} Carta ${String(key)}` })
      .set('Authorization', bearer(users.collector));
    const [found] = (response.body as { data: { id: string; inCollection: unknown }[] }).data;
    return [found?.id, found?.inCollection];
  };

  it('CA3: a carta possuída vem com inCollection; a faltante, com null', async () => {
    expect(await inCollectionOf(43)).toEqual([cardOf(43), { status: 'OWNED', quantity: 1 }]);
    expect(await inCollectionOf(53)).toEqual([cardOf(53), null]);
  });
});
