import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import type { CollectionCardStatus, UserRole, UserStatus } from '@/generated/prisma/enums';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

const app = createApp();
const TAG = `cc12${crypto.randomUUID().replace(/-/g, '').slice(0, 6)}`;
const MARKER = `compartilhar-${TAG}`;
const ME = '/api/v1/collections/me';
const SHARED = '/api/v1/collections/shared';

interface TestUser {
  id: string;
  role: UserRole;
  username: string | null;
}

interface UserSeed {
  name: string;
  role?: UserRole;
  username?: string;
  status?: UserStatus;
  deleted?: boolean;
}

type Mark = [card: string, status: CollectionCardStatus, quantity: number];

interface SharedBody {
  owner: { id: string; username: string };
  isPublic: boolean;
  albums: unknown[];
}

interface Body<T> {
  data: T;
  meta: { totalPages: number };
  error: string;
}

const bodyOf = <T = unknown>(response: { body: unknown }) => response.body as Body<T>;

const users: Record<string, TestUser> = {};
const albumIds: Record<string, string> = {};
const cardIds: Record<string, string> = {};

const bearer = ({ id, role }: TestUser) => `Bearer ${signAccessToken({ id, role })}`;
const asUser = (user: TestUser) => ({
  get: (path: string) => request(app).get(path).set('Authorization', bearer(user)),
  patch: (path: string, body: object) =>
    request(app).patch(path).set('Authorization', bearer(user)).send(body),
  post: (path: string) => request(app).post(path).set('Authorization', bearer(user)),
});
const usernameOf = (key: string) => `${TAG}.${key}`;
const shareLinkOf = async (user: TestUser) =>
  (await prisma.collection.findUniqueOrThrow({ where: { userId: user.id } })).shareLink;

async function createUser(key: string, seed: UserSeed): Promise<void> {
  users[key] = await prisma.user.create({
    data: {
      name: `${seed.name} ${MARKER}`,
      email: `${MARKER}-${key}@cromocard.dev`,
      role: seed.role ?? 'CUSTOMER',
      username: seed.username ?? null,
      status: seed.status ?? 'ACTIVE',
      deletedAt: seed.deleted ? new Date() : null,
    },
    select: { id: true, role: true, username: true },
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

async function createCollection(user: TestUser, isPublic: boolean, albums: [string, number][]) {
  const { id } = await prisma.collection.create({ data: { userId: user.id, isPublic } });
  await prisma.userAlbum.createMany({
    data: albums.map(([title, progressPercentage]) => ({
      collectionId: id,
      albumId: albumIds[title]!,
      progressPercentage,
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

async function seedUsers() {
  await createUser('ana', { name: 'Ana', username: usernameOf('ana') });
  await createUser('bruno', { name: 'Bruno' });
  await createUser('privado', { name: 'Paula', role: 'SELLER', username: usernameOf('privado') });
  await createUser('carla', { name: 'Carla', username: usernameOf('carla') });
  await createUser('velho', { name: 'Vitor', username: usernameOf('velho') });
  await createUser('suspenso', {
    name: 'Sérgio',
    username: usernameOf('suspenso'),
    status: 'SUSPENDED',
  });
  await createUser('excluido', { name: 'Eva', username: usernameOf('excluido'), deleted: true });
  await createUser('admin', { name: 'Admin', role: 'ADMIN', username: usernameOf('admin') });
}

async function seedCollections() {
  await createAlbum('Copa do Mundo', 54, ['Messi', 'Neymar', 'Vini']);
  await createAlbum('Brasileirão', 40, ['Hulk']);
  await createAlbum('Destinos Brilhantes', 120, []);
  await createAlbum('Romance Dawn', 50, []);
  await createAlbum('Fora da coleção', 10, ['Pelé']);
  const anaCollection = await createCollection(users.ana!, true, [
    ['Copa do Mundo', 66.67],
    ['Brasileirão', 2.5],
    ['Destinos Brilhantes', 0],
    ['Romance Dawn', 0],
  ]);
  await markCards(anaCollection, [
    ['Messi', 'DUPLICATE', 2],
    ['Neymar', 'OWNED', 1],
    ['Hulk', 'OWNED', 1],
  ]);
  await createCollection(users.privado!, false, [['Copa do Mundo', 10]]);
  await prisma.collection.create({
    data: { userId: users.velho!.id, isPublic: true, shareLink: usernameOf('ana') },
  });
  await prisma.card.create({
    data: { name: `${MARKER} Rascunho`, albumId: albumIds['Copa do Mundo']!, status: 'DRAFT' },
  });
}

beforeAll(async () => {
  await seedUsers();
  await seedCollections();
});

afterAll(async () => {
  const userIds = Object.values(users).map(({ id }) => id);
  const ofUsers = { collection: { userId: { in: userIds } } };
  await prisma.collectionCard.deleteMany({ where: ofUsers });
  await prisma.userAlbum.deleteMany({ where: ofUsers });
  await prisma.collection.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.card.deleteMany({ where: { name: { startsWith: MARKER } } });
  await prisma.album.deleteMany({ where: { title: { startsWith: MARKER } } });
  await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
});

describe('rotas /collections/me do compartilhamento', () => {
  it.each([
    ['get', `${ME}/sharing`],
    ['patch', ME],
    ['post', `${ME}/share-link`],
  ] as const)('CA7: %s %s sem token responde 401', async (method, path) => {
    const response = await request(app)[method](path);

    expect(response.status).toBe(401);
  });

  it('R1: o administrador recebe 403 ao gerar o link', async () => {
    const response = await asUser(users.admin!).post(`${ME}/share-link`);

    expect(response.status).toBe(403);
  });

  it('R14: o cliente sem nome de usuário lê a coleção privada e sem link', async () => {
    const response = await asUser(users.bruno!).get(`${ME}/sharing`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ data: { isPublic: false, shareLink: null, username: null } });
  });

  it('CA13: sem nome de usuário, gerar o link responde 422 USERNAME_REQUIRED', async () => {
    const response = await asUser(users.bruno!).post(`${ME}/share-link`);

    expect(response.status).toBe(422);
    expect(bodyOf(response).error).toBe('USERNAME_REQUIRED');
  });

  it('CA5: com a coleção privada, gerar o link responde 422 COLLECTION_PRIVATE', async () => {
    const response = await asUser(users.privado!).post(`${ME}/share-link`);

    expect(response.status).toBe(422);
    expect(bodyOf(response).error).toBe('COLLECTION_PRIVATE');
    expect(await shareLinkOf(users.privado!)).toBeNull();
  });

  it('CA12: ligar Coleção pública grava is_public e libera o link', async () => {
    const response = await asUser(users.privado!).patch(ME, { isPublic: true });

    expect(response.status).toBe(200);
    expect(bodyOf(response).data).toEqual({
      isPublic: true,
      shareLink: null,
      username: usernameOf('privado'),
    });
    expect((await asUser(users.privado!).post(`${ME}/share-link`)).status).toBe(200);
    await asUser(users.privado!).patch(ME, { isPublic: false });
  });

  it('VALIDATION_ERROR: PATCH sem isPublic booleano responde 400', async () => {
    const response = await asUser(users.privado!).patch(ME, { isPublic: 'sim' });

    expect(response.status).toBe(400);
    expect(bodyOf(response).error).toBe('VALIDATION_ERROR');
  });

  it('CA1: com a coleção pública, grava share_link com o nome de usuário e libera o link velho', async () => {
    const response = await asUser(users.ana!).post(`${ME}/share-link`);

    expect(response.status).toBe(200);
    expect(bodyOf(response).data).toEqual({
      isPublic: true,
      shareLink: usernameOf('ana'),
      username: usernameOf('ana'),
    });
    expect(await shareLinkOf(users.ana!)).toBe(usernameOf('ana'));
    expect(await shareLinkOf(users.velho!)).toBeNull();
  });

  it('CA2: gerar de novo devolve o mesmo link', async () => {
    const first = await asUser(users.ana!).post(`${ME}/share-link`);
    const again = await asUser(users.ana!).get(`${ME}/sharing`);

    expect(bodyOf<{ shareLink: string }>(again).data.shareLink).toBe(
      bodyOf<{ shareLink: string }>(first).data.shareLink,
    );
  });
});

describe('GET /api/v1/collections/shared/:username', () => {
  it('CA14 e CA6: o visitante sem login vê os 4 álbuns com o progresso, sem dados pessoais', async () => {
    const response = await request(app).get(`${SHARED}/${usernameOf('ana')}`);

    expect(response.status).toBe(200);
    expect(bodyOf<SharedBody>(response).data.owner).toEqual({
      id: users.ana!.id,
      username: usernameOf('ana'),
    });
    expect(bodyOf<SharedBody>(response).data.isPublic).toBe(true);
    expect(bodyOf<SharedBody>(response).data.albums).toHaveLength(4);
    expect(bodyOf<SharedBody>(response).data.albums).toContainEqual({
      albumId: albumIds['Copa do Mundo'],
      title: `${MARKER} Copa do Mundo`,
      coverUrl: null,
      totalCards: 54,
      ownedCards: 2,
      progressPercentage: 66.67,
    });
    expect(JSON.stringify(response.body)).not.toMatch(/Ana compartilhar|@cromocard\.dev/);
  });

  it('R9: o nome de usuário do endereço vale com maiúsculas e com o @', async () => {
    const response = await request(app).get(`${SHARED}/@${usernameOf('ana').toUpperCase()}`);

    expect(response.status).toBe(200);
    expect(bodyOf<SharedBody>(response).data.owner.username).toBe(usernameOf('ana'));
  });

  it('CA15: com a coleção privada, mostra o perfil sem os álbuns', async () => {
    const response = await request(app).get(`${SHARED}/${usernameOf('privado')}`);

    expect(response.status).toBe(200);
    expect(bodyOf(response).data).toEqual({
      owner: { id: users.privado!.id, username: usernameOf('privado') },
      isPublic: false,
      albums: [],
    });
  });

  it('CA15: sem coleção, mostra o perfil sem os álbuns e não cria a coleção', async () => {
    const response = await request(app).get(`${SHARED}/${usernameOf('carla')}`);

    expect(response.status).toBe(200);
    expect(bodyOf<SharedBody>(response).data.isPublic).toBe(false);
    expect(await prisma.collection.count({ where: { userId: users.carla!.id } })).toBe(0);
  });

  it.each(['ninguem', 'suspenso', 'excluido'])(
    'CA15: o nome de usuário %s responde 404 PROFILE_NOT_FOUND',
    async (key) => {
      const response = await request(app).get(`${SHARED}/${usernameOf(key)}`);

      expect(response.status).toBe(404);
      expect(bodyOf(response).error).toBe('PROFILE_NOT_FOUND');
    },
  );

  it('CA6: depois de a coleção ficar privada, o mesmo link não mostra os álbuns', async () => {
    await asUser(users.ana!).patch(ME, { isPublic: false });

    const response = await request(app).get(`${SHARED}/${usernameOf('ana')}`);

    expect(response.status).toBe(200);
    expect(bodyOf(response).data).toMatchObject({ isPublic: false, albums: [] });
    await asUser(users.ana!).patch(ME, { isPublic: true });
  });
});

describe('GET /api/v1/collections/shared/:username/albums/:albumId/cards', () => {
  const cardsOf = (username: string, album: string, query = '') =>
    request(app).get(`${SHARED}/${username}/albums/${albumIds[album]}/cards${query}`);

  it('CA6: o visitante vê as cartas do álbum com a marcação do dono, sem preço nem rascunho', async () => {
    const response = await cardsOf(usernameOf('ana'), 'Copa do Mundo');

    expect(response.status).toBe(200);
    expect(bodyOf(response).meta).toEqual({ page: 1, pageSize: 24, total: 3, totalPages: 1 });
    const byName = Object.fromEntries(
      bodyOf<{ name: string }[]>(response).data.map((card) => [
        card.name.replace(`${MARKER} `, ''),
        card,
      ]),
    );
    expect(Object.keys(byName).sort()).toEqual(['Messi', 'Neymar', 'Vini']);
    expect(byName.Messi).toEqual({
      cardId: cardIds.Messi,
      name: `${MARKER} Messi`,
      frontImageUrl: null,
      status: 'DUPLICATE',
      quantity: 2,
    });
    expect(byName.Vini).toMatchObject({ status: 'MISSING', quantity: 0 });
  });

  it('R9: pagina as cartas do álbum', async () => {
    const response = await cardsOf(usernameOf('ana'), 'Copa do Mundo', '?pageSize=2&page=2');

    expect(bodyOf(response).data).toHaveLength(1);
    expect(bodyOf(response).meta.totalPages).toBe(2);
  });

  it('R9: um álbum que não está na coleção devolve a lista vazia', async () => {
    const response = await cardsOf(usernameOf('ana'), 'Fora da coleção');

    expect(response.status).toBe(200);
    expect(bodyOf(response).data).toEqual([]);
  });

  it('CA6: com a coleção privada, as cartas respondem 404 COLLECTION_NOT_FOUND', async () => {
    const response = await cardsOf(usernameOf('privado'), 'Copa do Mundo');

    expect(response.status).toBe(404);
    expect(bodyOf(response).error).toBe('COLLECTION_NOT_FOUND');
  });

  it('VALIDATION_ERROR: álbum que não é uuid responde 400', async () => {
    const response = await request(app).get(`${SHARED}/${usernameOf('ana')}/albums/copa/cards`);

    expect(response.status).toBe(400);
  });
});
