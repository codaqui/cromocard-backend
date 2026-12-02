import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

const app = createApp();
const GROUPS = '/api/v1/groups';
const MARKER = `admgrupo-${crypto.randomUUID().slice(0, 8)}`;

type Person = 'creator' | 'admin' | 'member' | 'applicant' | 'outsider';
const ids = {} as Record<Person, string>;
const tokens = {} as Record<Person, string>;
let groupId = '';

const as = (person: Person) => ({ Authorization: `Bearer ${tokens[person]}` });
const dataOf = <T>(res: request.Response) => (res.body as { data: T }).data;
const errorOf = (res: request.Response) => (res.body as { error: string }).error;

async function createUser(key: Person) {
  const user = await prisma.user.create({
    data: {
      name: `Adm ${key} ${MARKER}`,
      username: `${key.slice(0, 6)}${MARKER.slice(-8)}`,
      email: `${MARKER}-${key}@cromocard.dev`,
      role: 'CUSTOMER',
    },
  });
  return user.id;
}

async function createGroupWithMembers() {
  const group = await prisma.group.create({
    data: {
      name: `Grupo ${MARKER}`,
      creatorId: ids.creator,
      accessType: 'CLOSED',
      members: {
        create: [
          { userId: ids.creator, role: 'ADMIN' },
          { userId: ids.admin, role: 'ADMIN' },
          { userId: ids.member, role: 'MEMBER' },
        ],
      },
    },
  });
  return group.id;
}

const pendingRequest = () =>
  prisma.groupJoinRequest.create({ data: { groupId, userId: ids.applicant } });

const notificationsOf = (userId: string) =>
  prisma.notification.findMany({ where: { userId }, select: { type: true } });

beforeAll(async () => {
  for (const person of ['creator', 'admin', 'member', 'applicant', 'outsider'] as Person[]) {
    ids[person] = await createUser(person);
    tokens[person] = signAccessToken({ id: ids[person], role: 'CUSTOMER' });
  }
});

beforeEach(async () => {
  groupId = await createGroupWithMembers();
});

describe('POST /groups — criar grupo', () => {
  it('CA1: cria o grupo fechado com o criador como ADMIN e status ACTIVE', async () => {
    const res = await request(app)
      .post(GROUPS)
      .set(as('outsider'))
      .send({
        name: `Novo ${MARKER}`,
        description: 'Trocas de Pokémon',
        coverImageUrl: 'https://cdn.cromocard.dev/groups/capa.png',
        accessType: 'CLOSED',
      });

    expect(res.status).toBe(201);
    const group = dataOf<{ id: string; accessType: string; status: string }>(res);
    expect(group).toMatchObject({ accessType: 'CLOSED', status: 'ACTIVE' });
    const membership = await prisma.groupMember.findFirstOrThrow({ where: { groupId: group.id } });
    expect(membership).toMatchObject({ userId: ids.outsider, role: 'ADMIN' });
  });

  it('CA2: sem nome ou sem tipo de acesso responde 400 e não grava nada', async () => {
    const mine = { where: { creatorId: ids.outsider } };
    const before = await prisma.group.count(mine);
    const noName = await request(app).post(GROUPS).set(as('outsider')).send({ accessType: 'OPEN' });
    const noAccess = await request(app).post(GROUPS).set(as('outsider')).send({ name: 'Sem tipo' });

    expect([noName.status, noAccess.status]).toEqual([400, 400]);
    expect(errorOf(noName)).toBe('VALIDATION_ERROR');
    expect(await prisma.group.count(mine)).toBe(before);
  });

  it('CA10: sem login responde 401', async () => {
    const res = await request(app).post(GROUPS).send({ name: 'X', accessType: 'OPEN' });
    expect(res.status).toBe(401);
  });
});

describe('PATCH e DELETE /groups/:id — editar e excluir', () => {
  it('CA7: o administrador muda o nome e o tipo de acesso', async () => {
    const res = await request(app)
      .patch(`${GROUPS}/${groupId}`)
      .set(as('admin'))
      .send({ name: `Renomeado ${MARKER}`, accessType: 'OPEN' });

    expect(res.status).toBe(200);
    expect(dataOf(res)).toMatchObject({ name: `Renomeado ${MARKER}`, accessType: 'OPEN' });
  });

  it('CA7: nome vazio na edição responde 400', async () => {
    const res = await request(app)
      .patch(`${GROUPS}/${groupId}`)
      .set(as('admin'))
      .send({ name: ' ' });
    expect(res.status).toBe(400);
  });

  it('CA8: excluir grava deleted_at e o grupo some para todos', async () => {
    const res = await request(app).delete(`${GROUPS}/${groupId}`).set(as('admin'));

    expect(res.status).toBe(204);
    const group = await prisma.group.findUniqueOrThrow({ where: { id: groupId } });
    expect(group.deletedAt).not.toBeNull();
    const detail = await request(app).get(`${GROUPS}/${groupId}`).set(as('member'));
    expect(detail.status).toBe(404);
  });

  it('CA10: o MEMBER recebe 403 ao editar e excluir; grupo inexistente responde 404', async () => {
    const edit = await request(app)
      .patch(`${GROUPS}/${groupId}`)
      .set(as('member'))
      .send({ name: 'X' });
    const remove = await request(app).delete(`${GROUPS}/${groupId}`).set(as('member'));
    const missing = await request(app).delete(`${GROUPS}/${crypto.randomUUID()}`).set(as('admin'));

    expect([edit.status, remove.status, missing.status]).toEqual([403, 403, 404]);
    expect(errorOf(edit)).toBe('NOT_GROUP_ADMIN');
  });
});

describe('solicitações de entrada', () => {
  it('CA3 e CA17: aprovar torna o solicitante MEMBER, grava quem revisou e o avisa', async () => {
    const pending = await pendingRequest();
    const list = await request(app).get(`${GROUPS}/${groupId}/join-requests`).set(as('admin'));
    expect(dataOf<{ id: string }[]>(list).map(({ id }) => id)).toEqual([pending.id]);

    const res = await request(app)
      .post(`${GROUPS}/${groupId}/join-requests/${pending.id}/approve`)
      .set(as('admin'));

    expect(res.status).toBe(200);
    const reviewed = await prisma.groupJoinRequest.findUniqueOrThrow({ where: { id: pending.id } });
    expect(reviewed).toMatchObject({ status: 'APPROVED', reviewedById: ids.admin });
    expect(reviewed.reviewedAt).not.toBeNull();
    const membership = await prisma.groupMember.findFirstOrThrow({
      where: { groupId, userId: ids.applicant },
    });
    expect(membership.role).toBe('MEMBER');
    expect(await notificationsOf(ids.applicant)).toContainEqual({ type: 'GROUP_JOIN_APPROVED' });
    const after = await request(app).get(`${GROUPS}/${groupId}/join-requests`).set(as('admin'));
    expect(dataOf<unknown[]>(after)).toEqual([]);
  });

  it('CA4 e CA17: recusar grava REJECTED, não cria membro e avisa o solicitante', async () => {
    const pending = await pendingRequest();

    const res = await request(app)
      .post(`${GROUPS}/${groupId}/join-requests/${pending.id}/reject`)
      .set(as('admin'));

    expect(dataOf(res)).toMatchObject({ status: 'REJECTED' });
    const membership = await prisma.groupMember.findFirst({
      where: { groupId, userId: ids.applicant },
    });
    expect(membership).toBeNull();
    expect(await notificationsOf(ids.applicant)).toContainEqual({ type: 'GROUP_JOIN_REJECTED' });
  });

  it('responder de novo dá 409 e solicitação de outro grupo dá 404', async () => {
    const pending = await pendingRequest();
    const approve = `${GROUPS}/${groupId}/join-requests/${pending.id}/approve`;
    await request(app).post(approve).set(as('admin'));

    const again = await request(app).post(approve).set(as('admin'));
    const missing = await request(app)
      .post(`${GROUPS}/${groupId}/join-requests/${crypto.randomUUID()}/reject`)
      .set(as('admin'));

    expect([errorOf(again), errorOf(missing)]).toEqual([
      'JOIN_REQUEST_ALREADY_REVIEWED',
      'JOIN_REQUEST_NOT_FOUND',
    ]);
  });
});

describe('membros', () => {
  const members = (query: Record<string, string> = {}) =>
    request(app).get(`${GROUPS}/${groupId}/members`).set(as('admin')).query(query);

  it('CA16: lista paginada com função e data de entrada, e a busca por nome ou @', async () => {
    const all = await members();
    const listed = dataOf<{ userId: string; role: string; joinedAt: string }[]>(all);
    expect(listed).toHaveLength(3);
    expect(listed.map(({ role }) => role)).toEqual(['ADMIN', 'ADMIN', 'MEMBER']);

    const found = await members({ search: '@member' });
    expect(dataOf<{ userId: string }[]>(found).map(({ userId }) => userId)).toEqual([ids.member]);
    expect((found.body as { meta: { total: number } }).meta.total).toBe(1);
  });

  it('CA6: promove o MEMBER a ADMIN', async () => {
    const res = await request(app)
      .patch(`${GROUPS}/${groupId}/members/${ids.member}`)
      .set(as('admin'))
      .send({ role: 'ADMIN' });

    expect(dataOf(res)).toMatchObject({ userId: ids.member, role: 'ADMIN' });
  });

  it('CA5 e CA17: remover grava deleted_at, tira o acesso e avisa o membro', async () => {
    const res = await request(app)
      .delete(`${GROUPS}/${groupId}/members/${ids.member}`)
      .set(as('admin'));

    expect(res.status).toBe(204);
    const removed = await prisma.groupMember.findFirstOrThrow({
      where: { groupId, userId: ids.member },
    });
    expect(removed.deletedAt).not.toBeNull();
    expect(await notificationsOf(ids.member)).toContainEqual({ type: 'GROUP_MEMBER_REMOVED' });
    const detail = await request(app).get(`${GROUPS}/${groupId}`).set(as('member'));
    expect(dataOf<{ myRole: string | null }>(detail).myRole).toBeNull();
  });

  it('CA14: o criador não é removido e o último administrador não sai nem é rebaixado', async () => {
    const creator = await request(app)
      .delete(`${GROUPS}/${groupId}/members/${ids.creator}`)
      .set(as('admin'));
    expect(errorOf(creator)).toBe('CANNOT_REMOVE_CREATOR');

    await request(app)
      .patch(`${GROUPS}/${groupId}/members/${ids.admin}`)
      .set(as('creator'))
      .send({ role: 'MEMBER' });
    const demote = await request(app)
      .patch(`${GROUPS}/${groupId}/members/${ids.creator}`)
      .set(as('creator'))
      .send({ role: 'MEMBER' });

    expect(demote.status).toBe(422);
    expect(errorOf(demote)).toBe('LAST_GROUP_ADMIN');
  });

  it('o administrador remove outro administrador enquanto sobra um, e mudar para a mesma função não muda nada', async () => {
    const same = await request(app)
      .patch(`${GROUPS}/${groupId}/members/${ids.member}`)
      .set(as('admin'))
      .send({ role: 'MEMBER' });
    const removeAdmin = await request(app)
      .delete(`${GROUPS}/${groupId}/members/${ids.admin}`)
      .set(as('creator'));
    const missing = await request(app)
      .delete(`${GROUPS}/${groupId}/members/${ids.outsider}`)
      .set(as('creator'));

    expect(dataOf(same)).toMatchObject({ role: 'MEMBER' });
    expect(removeAdmin.status).toBe(204);
    expect(errorOf(missing)).toBe('MEMBER_NOT_FOUND');
  });

  it('CA10: o MEMBER recebe 403 em aprovar, listar, promover, remover e fixar', async () => {
    const responses = await Promise.all([
      request(app).get(`${GROUPS}/${groupId}/join-requests`).set(as('member')),
      request(app).get(`${GROUPS}/${groupId}/members`).set(as('member')),
      request(app)
        .patch(`${GROUPS}/${groupId}/members/${ids.admin}`)
        .set(as('member'))
        .send({ role: 'MEMBER' }),
      request(app).delete(`${GROUPS}/${groupId}/members/${ids.admin}`).set(as('member')),
      request(app)
        .put(`${GROUPS}/${groupId}/messages/${crypto.randomUUID()}/pin`)
        .set(as('member'))
        .send({ pinned: true }),
    ]);

    expect(responses.map(({ status }) => status)).toEqual([403, 403, 403, 403, 403]);
  });
});

describe('PUT /groups/:id/messages/:messageId/pin', () => {
  const message = (content: string) =>
    prisma.groupMessage.create({ data: { groupId, authorId: ids.member, content } });
  const pin = (messageId: string, pinned: boolean) =>
    request(app)
      .put(`${GROUPS}/${groupId}/messages/${messageId}/pin`)
      .set(as('admin'))
      .send({ pinned });

  it('CA9 e CA15: fixar guarda quem fixou, desafixa a anterior e desafixar limpa', async () => {
    const first = await message('Regras de troca');
    const second = await message('Encontro sábado');
    await pin(first.id, true);

    const res = await pin(second.id, true);

    expect(dataOf(res)).toMatchObject({ id: second.id, pinned: true, pinnedBy: { id: ids.admin } });
    const previous = await prisma.groupMessage.findUniqueOrThrow({ where: { id: first.id } });
    expect(previous).toMatchObject({ pinned: false, pinnedById: null, pinnedAt: null });

    const unpinned = await pin(second.id, false);
    expect(dataOf(unpinned)).toMatchObject({ pinned: false, pinnedAt: null, pinnedBy: null });
  });

  it('mensagem de outro grupo responde 404 e corpo inválido responde 400', async () => {
    const missing = await pin(crypto.randomUUID(), true);
    const invalid = await request(app)
      .put(`${GROUPS}/${groupId}/messages/${crypto.randomUUID()}/pin`)
      .set(as('admin'))
      .send({ pinned: 'sim' });

    expect(errorOf(missing)).toBe('GROUP_MESSAGE_NOT_FOUND');
    expect(invalid.status).toBe(400);
  });
});
