import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import type { UserRole } from '@/generated/prisma/enums';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

const app = createApp();
const REQUESTS = '/api/v1/catalog-requests';
const MINE = '/api/v1/me/catalog-requests';
const ADMIN = '/api/v1/admin/catalog-requests';
const MARKER = `pedido-carta-${crypto.randomUUID().slice(0, 8)}`;
const FRONT_IMAGE_URL = 'http://localhost:3000/uploads/requests/u/frente.png';
const UNKNOWN_ID = '0199a000-0000-7000-8000-000000000099';

interface MyRequest {
  id: string;
  code: string;
  type: string;
  status: string;
  name: string;
  album: string | null;
  category: string | null;
}

interface Options {
  albums: { id: string; title: string; franchise: { id: string; name: string } | null }[];
  categories: { id: string; name: string }[];
}

interface ErrorBody {
  error: string;
  details?: { field: string; message: string }[];
}

const tokens = {} as Record<'customer' | 'seller' | 'admin', string>;
const ids = {} as Record<'customer' | 'admin' | 'root' | 'child' | 'album' | 'inactive', string>;
const references = {} as Record<'rarityId' | 'languageId', string>;

async function createUser(key: string, role: UserRole) {
  const user = await prisma.user.create({
    data: { name: `Pedido ${key}`, email: `${MARKER}-${key}@cromocard.dev`, role },
  });
  return { id: user.id, token: signAccessToken({ id: user.id, role }) };
}

const as = (token: string) => ({ Authorization: `Bearer ${token}` });
const dataOf = <T>(res: request.Response) => (res.body as { data: T }).data;
const errorOf = (res: request.Response) => res.body as ErrorBody;

function cardData(overrides: Record<string, unknown> = {}) {
  return {
    name: `${MARKER} Messi`,
    number: 'GB-10',
    albumId: ids.album,
    categoryId: ids.root,
    ...references,
    releaseYear: 2026,
    frontImageUrl: FRONT_IMAGE_URL,
    ...overrides,
  };
}

const send = (data: object, token = tokens.customer) =>
  request(app).post(REQUESTS).set(as(token)).send({ type: 'CARD', data });

beforeAll(async () => {
  const [customer, seller, admin] = await Promise.all([
    createUser('cliente', 'CUSTOMER'),
    createUser('vendedor', 'SELLER'),
    createUser('admin', 'ADMIN'),
  ]);
  Object.assign(tokens, { customer: customer.token, seller: seller.token, admin: admin.token });
  const root = await prisma.category.create({ data: { name: `${MARKER} Futebol` } });
  const child = await prisma.category.create({
    data: { name: `${MARKER} Copa`, parentCategoryId: root.id },
  });
  const album = await prisma.album.create({
    data: { title: `${MARKER} Copa 2026`, publisher: 'Panini', categoryId: child.id },
  });
  const inactive = await prisma.album.create({
    data: { title: `${MARKER} Inativo`, status: 'INACTIVE' },
  });
  Object.assign(ids, {
    customer: customer.id,
    admin: admin.id,
    root: root.id,
    child: child.id,
    album: album.id,
    inactive: inactive.id,
  });
  const rarity = await prisma.rarity.upsert({
    where: { name: 'Comum' },
    update: {},
    create: { name: 'Comum', sortOrder: 1 },
  });
  const language = await prisma.language.upsert({
    where: { code: 'pt-BR' },
    update: {},
    create: { name: 'Português', code: 'pt-BR' },
  });
  Object.assign(references, { rarityId: rarity.id, languageId: language.id });
});

afterAll(async () => {
  const users = { email: { startsWith: MARKER } };
  await prisma.notification.deleteMany({ where: { user: users } });
  await prisma.catalogRequest.deleteMany({ where: { requester: users } });
  await prisma.auditLog.deleteMany({ where: { admin: users } });
  await prisma.card.deleteMany({ where: { name: { startsWith: MARKER } } });
  await prisma.album.deleteMany({ where: { title: { startsWith: MARKER } } });
  await prisma.category.deleteMany({ where: { parentCategoryId: ids.root } });
  await prisma.category.deleteMany({ where: { name: { startsWith: MARKER } } });
  await prisma.user.deleteMany({ where: users });
});

describe('Solicitar cadastro da carta (CCD023)', () => {
  it('CA8: sem login responde 401 e o admin recebe 403', async () => {
    expect(
      (await request(app).post(REQUESTS).send({ type: 'CARD', data: cardData() })).status,
    ).toBe(401);
    expect((await request(app).get(MINE)).status).toBe(401);
    expect((await send(cardData(), tokens.admin)).status).toBe(403);
    expect((await request(app).get(`${REQUESTS}/options`).set(as(tokens.admin))).status).toBe(403);
  });

  it('CA12: as opções trazem o álbum ativo com a franquia raiz e deixam o inativo de fora', async () => {
    const res = await request(app).get(`${REQUESTS}/options`).set(as(tokens.customer));
    const { albums } = dataOf<Options>(res);

    expect(res.status).toBe(200);
    expect(albums.find(({ id }) => id === ids.album)?.franchise).toEqual({
      id: ids.root,
      name: `${MARKER} Futebol`,
    });
    expect(albums.some(({ id }) => id === ids.inactive)).toBe(false);
  });

  it('CA1: grava a carta pendente com o cliente e o admin consegue aprovar pela fila da CCD064', async () => {
    // Os opcionais em branco chegam como null, como a tela envia.
    const res = await send(cardData({ backImageUrl: null, releaseYear: null }));

    expect(res.status).toBe(201);
    const created = dataOf<MyRequest>(res);
    expect(created).toMatchObject({
      type: 'CARD',
      status: 'PENDING',
      album: `${MARKER} Copa 2026`,
    });
    const stored = await prisma.catalogRequest.findUniqueOrThrow({ where: { id: created.id } });
    expect(stored).toMatchObject({ requesterId: ids.customer, type: 'CARD', status: 'PENDING' });
    expect(stored.data).toMatchObject({
      categoryId: ids.child,
      releaseYear: null,
      backImageUrl: null,
    });

    const approval = await request(app)
      .post(`${ADMIN}/${created.id}/approve`)
      .set(as(tokens.admin));
    expect(approval.status).toBe(200);
    const card = await prisma.card.findFirstOrThrow({ where: { name: `${MARKER} Messi` } });
    expect(card).toMatchObject({ albumId: ids.album, categoryId: ids.child, releaseYear: null });
  });

  it('CA4: sem a foto do verso, a carta avulsa do vendedor é gravada', async () => {
    const res = await send(
      cardData({ albumId: null, number: '2', backImageUrl: undefined }),
      tokens.seller,
    );

    expect(res.status).toBe(201);
    expect(dataOf<MyRequest>(res)).toMatchObject({ album: null, category: `${MARKER} Futebol` });
  });

  it('CA2: sem a foto da frente responde 400 e nada é gravado', async () => {
    const before = await prisma.catalogRequest.count({ where: { requesterId: ids.customer } });

    const res = await send(cardData({ frontImageUrl: undefined }));

    expect(res.status).toBe(400);
    expect(errorOf(res).details).toContainEqual({
      field: 'data.frontImageUrl',
      message: 'Informe a foto da frente.',
    });
    expect(await prisma.catalogRequest.count({ where: { requesterId: ids.customer } })).toBe(
      before,
    );
  });

  it('CA3: sem nome, número, álbum, raridade e idioma responde 400 VALIDATION_ERROR por campo', async () => {
    const res = await send({ frontImageUrl: FRONT_IMAGE_URL });

    expect(res.status).toBe(400);
    expect(errorOf(res).error).toBe('VALIDATION_ERROR');
    expect(errorOf(res).details?.map(({ field }) => field)).toEqual(
      expect.arrayContaining([
        'data.name',
        'data.number',
        'data.albumId',
        'data.rarityId',
        'data.languageId',
      ]),
    );
  });

  it('CA3: carta avulsa sem franquia responde 400 com a franquia pendente', async () => {
    const res = await send(cardData({ albumId: null, categoryId: null }));

    expect(res.status).toBe(400);
    expect(errorOf(res).details).toEqual([
      { field: 'data.categoryId', message: 'Informe a franquia.' },
    ]);
  });

  it('R5: álbum inativo ou raridade inexistente responde 422 INVALID_REFERENCE', async () => {
    const inactive = await send(cardData({ albumId: ids.inactive }));
    const unknownRarity = await send(cardData({ rarityId: UNKNOWN_ID }));

    expect(inactive.status).toBe(422);
    expect(errorOf(inactive).details?.[0]?.field).toBe('data.albumId');
    expect(unknownRarity.status).toBe(422);
    expect(errorOf(unknownRarity)).toMatchObject({
      error: 'INVALID_REFERENCE',
      details: [{ field: 'data.rarityId' }],
    });
  });

  it('R14: lista as solicitações do cliente, da mais nova à mais antiga, com o total', async () => {
    await send(cardData({ name: `${MARKER} Neymar`, number: '11' }));

    const res = await request(app).get(MINE).set(as(tokens.customer));
    const items = dataOf<MyRequest[]>(res);

    expect(res.status).toBe(200);
    expect(items[0]?.name).toBe(`${MARKER} Neymar`);
    expect(items.map(({ status }) => status)).toContain('APPROVED');
    expect((res.body as { meta: { pageSize: number; total: number } }).meta).toMatchObject({
      pageSize: 3,
      total: 2,
    });
  });
});

describe('Solicitar álbum (CCD010)', () => {
  const albumData = (overrides: Record<string, unknown> = {}) => ({
    title: `${MARKER} Brasileirão 2026`,
    publisher: 'Panini',
    year: 2026,
    categoryId: ids.root,
    ...overrides,
  });
  const sendAlbum = (data: object, token = tokens.customer) =>
    request(app).post(REQUESTS).set(as(token)).send({ type: 'ALBUM', data });

  it('R10: as opções trazem as editoras já usadas e o código dos idiomas', async () => {
    const res = await request(app).get(`${REQUESTS}/options`).set(as(tokens.customer));
    const options = dataOf<{ publishers: string[]; languages: { code: string }[] }>(res);

    expect(options.publishers).toContain('Panini');
    expect(options.languages.map(({ code }) => code)).toContain('pt-BR');
  });

  it('CA1: grava o álbum pendente, que entra na fila de álbuns do admin e pode ser aprovado', async () => {
    // O link e a capa em branco chegam como null, como a tela envia.
    const res = await sendAlbum(
      albumData({ totalCards: 520, languageCode: 'pt-BR', referenceUrl: null, coverUrl: null }),
    );

    expect(res.status).toBe(201);
    const created = dataOf<MyRequest>(res);
    expect(created).toMatchObject({
      type: 'ALBUM',
      status: 'PENDING',
      name: `${MARKER} Brasileirão 2026`,
    });
    const queue = await request(app)
      .get(ADMIN)
      .set(as(tokens.admin))
      .query({ type: 'ALBUM', pageSize: 100 });
    expect(dataOf<{ id: string }[]>(queue).map(({ id }) => id)).toContain(created.id);

    const approval = await request(app)
      .post(`${ADMIN}/${created.id}/approve`)
      .set(as(tokens.admin));
    expect(approval.status).toBe(200);
    const album = await prisma.album.findFirstOrThrow({
      where: { title: `${MARKER} Brasileirão 2026` },
    });
    expect(album).toMatchObject({ publisher: 'Panini', year: 2026, categoryId: ids.root });
  });

  it('CA2: sem os opcionais, o álbum é gravado', async () => {
    expect((await sendAlbum(albumData({ title: `${MARKER} Sem opcionais` }))).status).toBe(201);
  });

  it('CA3: sem o título responde 400 VALIDATION_ERROR com o campo e nada é gravado', async () => {
    const res = await sendAlbum(albumData({ title: undefined }));

    expect(res.status).toBe(400);
    expect(errorOf(res).details).toContainEqual({
      field: 'data.title',
      message: 'Informe o nome do álbum.',
    });
  });

  it('CA4 e R1: sem login responde 401 e o admin recebe 403', async () => {
    expect(
      (await request(app).post(REQUESTS).send({ type: 'ALBUM', data: albumData() })).status,
    ).toBe(401);
    expect((await sendAlbum(albumData(), tokens.admin)).status).toBe(403);
  });

  it('R5: idioma que não existe responde 422 INVALID_REFERENCE', async () => {
    const res = await sendAlbum(albumData({ languageCode: 'xx' }));

    expect(res.status).toBe(422);
    expect(errorOf(res).details).toEqual([
      { field: 'data.languageCode', message: 'O idioma não está disponível no catálogo.' },
    ]);
  });
});
