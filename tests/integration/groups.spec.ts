import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

const app = createApp();
const GROUPS = '/api/v1/groups';
const MARKER = `grupos-${crypto.randomUUID().slice(0, 8)}`;

interface GroupCardBody {
  id: string;
  name: string;
  memberCount: number;
  myRole: string | null;
  myJoinRequest: { status: string } | null;
}

const ids = {} as Record<
  'ana' | 'bruno' | 'admin' | 'open' | 'closed' | 'busy' | 'suspended' | 'deleted',
  string
>;
const tokens = {} as Record<'ana' | 'bruno' | 'admin', string>;

const as = (token: string) => ({ Authorization: `Bearer ${token}` });
const dataOf = <T>(res: request.Response) => (res.body as { data: T }).data;
const errorOf = (res: request.Response) => (res.body as { error: string }).error;
const list = (query: Record<string, string>, token = tokens.ana) =>
  request(app)
    .get(GROUPS)
    .set(as(token))
    .query({ search: MARKER, ...query });
const join = (groupId: string, token = tokens.ana) =>
  request(app).post(`${GROUPS}/${groupId}/join`).set(as(token));
const namesOf = (res: request.Response) => dataOf<GroupCardBody[]>(res).map(({ name }) => name);

async function createUser(key: string, role: 'CUSTOMER' | 'ADMIN' = 'CUSTOMER') {
  const user = await prisma.user.create({
    data: { name: `Grupos ${key}`, email: `${MARKER}-${key}@cromocard.dev`, role },
  });
  return user.id;
}

async function createGroup(name: string, extra: Record<string, unknown> = {}) {
  const group = await prisma.group.create({
    data: {
      name: `${name} ${MARKER}`,
      description: `Descrição de ${name}`,
      creatorId: ids.bruno,
      accessType: 'OPEN',
      members: { create: { userId: ids.bruno, role: 'ADMIN' } },
      ...extra,
    },
  });
  return group.id;
}

beforeAll(async () => {
  Object.assign(ids, {
    ana: await createUser('ana'),
    bruno: await createUser('bruno'),
    admin: await createUser('admin', 'ADMIN'),
  });
  Object.assign(ids, {
    open: await createGroup('Aberto'),
    closed: await createGroup('Fechado', { accessType: 'CLOSED' }),
    busy: await createGroup('Movimentado'),
    suspended: await createGroup('Suspenso', { status: 'SUSPENDED' }),
    deleted: await createGroup('Excluido', { deletedAt: new Date() }),
  });
  await prisma.groupMessage.create({
    data: { groupId: ids.busy, authorId: ids.bruno, content: 'Oi' },
  });
  Object.assign(tokens, {
    ana: signAccessToken({ id: ids.ana, role: 'CUSTOMER' }),
    bruno: signAccessToken({ id: ids.bruno, role: 'CUSTOMER' }),
    admin: signAccessToken({ id: ids.admin, role: 'ADMIN' }),
  });
});

describe('GET /groups', () => {
  it('CA7: exige login e recusa o admin da plataforma', async () => {
    expect((await request(app).get(GROUPS)).status).toBe(401);
    expect((await list({}, tokens.admin)).status).toBe(403);
  });

  it('CA1, CA6, L4: busca, esconde suspenso e excluído e ordena por mais ativos', async () => {
    const res = await list({});
    expect(res.status).toBe(200);
    expect(namesOf(res)).toEqual([
      `Movimentado ${MARKER}`,
      `Aberto ${MARKER}`,
      `Fechado ${MARKER}`,
    ]);
    expect(dataOf<GroupCardBody[]>(res)[0]).toMatchObject({ memberCount: 1, myRole: null });
  });

  it('L4: ordena por nome', async () => {
    expect(namesOf(await list({ sort: 'NAME' }))[0]).toBe(`Aberto ${MARKER}`);
  });

  it('CA6, R6: sem busca, pagina os grupos visíveis com o total', async () => {
    const page = (pageNumber: number) =>
      request(app)
        .get(GROUPS)
        .set(as(tokens.bruno))
        .query({ tab: 'ADMIN', sort: 'NAME', pageSize: 1, page: pageNumber });
    const [first, second] = await Promise.all([page(1), page(2)]);

    expect(first.status).toBe(200);
    expect(namesOf(first)).toEqual([`Aberto ${MARKER}`]);
    expect(namesOf(second)).toEqual([`Fechado ${MARKER}`]);
    expect((second.body as { meta: { total: number } }).meta).toMatchObject({ total: 3 });
  });

  it('L3: a aba Que Administro traz os grupos do administrador', async () => {
    expect(namesOf(await list({ tab: 'ADMIN' }, tokens.bruno))).toHaveLength(3);
    expect(namesOf(await list({ tab: 'ADMIN' }))).toEqual([]);
  });

  it('busca pela descrição', async () => {
    const res = await request(app)
      .get(GROUPS)
      .set(as(tokens.ana))
      .query({ search: 'Descrição de Movimentado' });
    expect(namesOf(res)).toContain(`Movimentado ${MARKER}`);
  });
});

describe('POST /groups/:id/join', () => {
  it('CA7: exige login', async () => {
    expect((await request(app).post(`${GROUPS}/${ids.open}/join`)).status).toBe(401);
  });

  it('CA2: grupo aberto grava o membro', async () => {
    const res = await join(ids.open);
    expect(res.status).toBe(200);
    expect(dataOf(res)).toEqual({ groupId: ids.open, result: 'MEMBER' });
    expect((await join(ids.open)).status).toBe(409);
  });

  it('CA3: quem saiu volta na mesma linha', async () => {
    const where = { groupId_userId: { groupId: ids.open, userId: ids.ana } };
    const before = await prisma.groupMember.update({ where, data: { deletedAt: new Date() } });
    expect((await join(ids.open)).status).toBe(200);
    const after = await prisma.groupMember.findUniqueOrThrow({ where });
    expect(after).toMatchObject({ id: before.id, deletedAt: null, role: 'MEMBER' });
  });

  it('CA4, L15, L16: grupo fechado cria a solicitação e avisa o administrador', async () => {
    const res = await join(ids.closed);
    expect(res.status).toBe(201);
    expect(dataOf(res)).toMatchObject({ groupId: ids.closed, result: 'PENDING' });
    const second = await join(ids.closed);
    expect([second.status, errorOf(second)]).toEqual([409, 'JOIN_REQUEST_PENDING']);
    const notice = await prisma.notification.findFirst({
      where: { userId: ids.bruno, type: 'GROUP_JOIN_REQUEST' },
    });
    expect(notice?.referenceLink).toBe(`/comunidades/${ids.closed}/administrar`);
    const mine = dataOf<GroupCardBody[]>(await list({ tab: 'MINE' }));
    expect(mine.find(({ id }) => id === ids.closed)?.myJoinRequest?.status).toBe('PENDING');
  });

  it('L15: dois pedidos ao mesmo tempo gravam uma solicitação só', async () => {
    const racer = await createUser('pedidos-simultaneos');
    const token = signAccessToken({ id: racer, role: 'CUSTOMER' });
    const responses = await Promise.all([join(ids.closed, token), join(ids.closed, token)]);

    expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(
      await prisma.groupJoinRequest.count({ where: { groupId: ids.closed, userId: racer } }),
    ).toBe(1);
  });

  it('L15: recusada permite pedir de novo', async () => {
    await prisma.groupJoinRequest.updateMany({
      where: { groupId: ids.closed, userId: ids.ana },
      data: { status: 'REJECTED' },
    });
    expect((await join(ids.closed)).status).toBe(201);
  });

  it('CA6: suspenso e excluído respondem 404', async () => {
    expect(errorOf(await join(ids.suspended))).toBe('GROUP_NOT_FOUND');
    expect((await join(ids.deleted)).status).toBe(404);
  });
});

describe('GET /groups/:id', () => {
  it('L11: mostra o grupo com os administradores', async () => {
    const res = await request(app).get(`${GROUPS}/${ids.closed}`).set(as(tokens.ana));
    expect(res.status).toBe(200);
    expect(dataOf<{ admins: { id: string }[] }>(res).admins).toEqual([
      { id: ids.bruno, name: 'Grupos bruno' },
    ]);
  });

  it('CA6: grupo suspenso responde 404', async () => {
    const res = await request(app).get(`${GROUPS}/${ids.suspended}`).set(as(tokens.ana));
    expect(res.status).toBe(404);
  });
});
