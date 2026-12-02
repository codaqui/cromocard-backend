import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { io as connect, type Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import { groupMessagesService } from '@/domains/community/group-messages/group-messages.module';
import { createGroupChatSocketHandlers } from '@/domains/community/group-messages/group-messages.socket';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';
import { createSocketServer } from '@/socket/socket-server';
import type { AckResponse, AppSocketServer } from '@/socket/socket.types';

const app = createApp();
const GROUPS = '/api/v1/groups';
const MARKER = `chatgrp-${crypto.randomUUID().slice(0, 8)}`;

type Person = 'admin' | 'member' | 'muted' | 'outsider';
const ids = {} as Record<Person, string>;
const tokens = {} as Record<Person, string>;
let groupId = '';

interface Message {
  id: string;
  groupId: string;
  content: string;
  author: { id: string };
}

const as = (person: Person) => ({ Authorization: `Bearer ${tokens[person]}` });
const dataOf = <T>(res: request.Response) => (res.body as { data: T }).data;
const errorOf = (res: request.Response) => (res.body as { error: string }).error;

async function createUser(key: Person) {
  const user = await prisma.user.create({
    data: {
      name: `Chat ${key} ${MARKER}`,
      username: `${key.slice(0, 5)}${MARKER.slice(-8)}`,
      email: `${MARKER}-${key}@cromocard.dev`,
      role: 'CUSTOMER',
    },
  });
  return user.id;
}

async function createGroup(status: 'ACTIVE' | 'SUSPENDED' = 'ACTIVE') {
  const group = await prisma.group.create({
    data: {
      name: `Chat ${MARKER}`,
      description: 'Trocas de cartas',
      creatorId: ids.admin,
      accessType: 'OPEN',
      status,
      members: {
        create: [
          { userId: ids.admin, role: 'ADMIN' },
          { userId: ids.member },
          { userId: ids.muted, mutedUntil: new Date(Date.now() + 86_400_000) },
        ],
      },
    },
  });
  return group.id;
}

const messages = (count: number) =>
  Array.from({ length: count }, (_, index) =>
    prisma.groupMessage.create({
      data: { groupId, authorId: ids.member, content: `Mensagem ${index + 1}` },
    }),
  ).reduce<Promise<{ id: string }[]>>(
    async (all, next) => [...(await all), await next],
    Promise.resolve([]),
  );

let httpServer: HttpServer;
let io: AppSocketServer;
let url: string;
const clients: ClientSocket[] = [];

async function online(token: string): Promise<ClientSocket> {
  const socket = connect(url, {
    auth: { token },
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
  });
  clients.push(socket);
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });
  return socket;
}

const emit = <T>(socket: ClientSocket, event: string, payload: unknown) =>
  socket.timeout(3000).emitWithAck(event, payload) as Promise<AckResponse<T>>;

const silence = (socket: ClientSocket, event: string) =>
  new Promise<boolean>((resolve) => {
    socket.once(event, () => resolve(false));
    setTimeout(() => resolve(true), 300);
  });

async function startServer(handlers: Parameters<typeof createSocketServer>[1]) {
  httpServer = createServer();
  io = createSocketServer(httpServer, handlers);
  await new Promise<void>((resolve) => httpServer.listen(0, resolve));
  url = `http://localhost:${(httpServer.address() as AddressInfo).port}`;
}

beforeAll(async () => {
  for (const person of ['admin', 'member', 'muted', 'outsider'] as Person[]) {
    ids[person] = await createUser(person);
    tokens[person] = signAccessToken({ id: ids[person], role: 'CUSTOMER' });
  }
  await startServer({ handlers: [createGroupChatSocketHandlers(groupMessagesService)] });
});

beforeEach(async () => {
  groupId = await createGroup();
});

afterEach(() => {
  clients.splice(0).forEach((socket) => socket.disconnect());
});

afterAll(async () => {
  await io.close();
});

describe('GET /groups/:id/chat e /messages', () => {
  it('CA1: traz as 50 mais recentes em ordem cronológica e as anteriores pelo nextCursor', async () => {
    const created = await messages(55);

    const first = await request(app).get(`${GROUPS}/${groupId}/messages`).set(as('member'));
    const page = dataOf<Message[]>(first);
    const { nextCursor } = (first.body as { meta: { nextCursor: string } }).meta;

    expect(page).toHaveLength(50);
    expect(page[0]?.content).toBe('Mensagem 6');
    expect(page.at(-1)?.content).toBe('Mensagem 55');
    expect(nextCursor).toBe(created[5]?.id);
    const older = await request(app)
      .get(`${GROUPS}/${groupId}/messages`)
      .set(as('member'))
      .query({ cursor: nextCursor });
    expect(dataOf<Message[]>(older).map(({ content }) => content)).toEqual([
      'Mensagem 1',
      'Mensagem 2',
      'Mensagem 3',
      'Mensagem 4',
      'Mensagem 5',
    ]);
    expect((older.body as { meta: { nextCursor: null } }).meta.nextCursor).toBeNull();
  });

  it('CA14: after traz só as posteriores, em ordem cronológica', async () => {
    const [first] = await messages(3);

    const res = await request(app)
      .get(`${GROUPS}/${groupId}/messages`)
      .set(as('member'))
      .query({ after: first?.id });

    expect(dataOf<Message[]>(res).map(({ content }) => content)).toEqual([
      'Mensagem 2',
      'Mensagem 3',
    ]);
  });

  it('CA5: o cabeçalho mostra a fixada; sem fixada, pinnedMessage é null', async () => {
    const empty = await request(app).get(`${GROUPS}/${groupId}/chat`).set(as('member'));
    expect(dataOf(empty)).toMatchObject({ pinnedMessage: null, memberCount: 3, myRole: 'MEMBER' });

    await prisma.groupMessage.create({
      data: { groupId, authorId: ids.admin, content: 'Regras do encontro', pinned: true },
    });
    const pinned = await request(app).get(`${GROUPS}/${groupId}/chat`).set(as('member'));

    expect(dataOf(pinned)).toMatchObject({ pinnedMessage: { content: 'Regras do encontro' } });
  });

  it('CA8: a mensagem removida pela moderação não aparece', async () => {
    await prisma.groupMessage.create({
      data: { groupId, authorId: ids.member, content: 'Removida', deletedAt: new Date() },
    });

    const res = await request(app).get(`${GROUPS}/${groupId}/messages`).set(as('member'));

    expect(dataOf<Message[]>(res)).toEqual([]);
  });

  it('CA9: sem login 401, não membro 403, grupo inexistente 404 e cursor com after 400', async () => {
    const anonymous = await request(app).get(`${GROUPS}/${groupId}/messages`);
    const outsider = await request(app).get(`${GROUPS}/${groupId}/messages`).set(as('outsider'));
    const missing = await request(app)
      .get(`${GROUPS}/${crypto.randomUUID()}/chat`)
      .set(as('member'));
    const both = await request(app)
      .get(`${GROUPS}/${groupId}/messages`)
      .set(as('member'))
      .query({ cursor: crypto.randomUUID(), after: crypto.randomUUID() });

    expect([anonymous.status, outsider.status, missing.status, both.status]).toEqual([
      401, 403, 404, 400,
    ]);
    expect(errorOf(outsider)).toBe('NOT_GROUP_MEMBER');
  });
});

describe('POST /groups/:id/leave', () => {
  it('CA13: o membro sai e o único administrador não sai', async () => {
    const left = await request(app).post(`${GROUPS}/${groupId}/leave`).set(as('member'));
    const lastAdmin = await request(app).post(`${GROUPS}/${groupId}/leave`).set(as('admin'));
    const outsider = await request(app).post(`${GROUPS}/${groupId}/leave`).set(as('outsider'));

    expect(left.status).toBe(204);
    const membership = await prisma.groupMember.findFirstOrThrow({
      where: { groupId, userId: ids.member },
    });
    expect(membership.deletedAt).not.toBeNull();
    expect(errorOf(lastAdmin)).toBe('LAST_GROUP_ADMIN');
    expect(errorOf(outsider)).toBe('MEMBER_NOT_FOUND');
  });
});

describe('chat em tempo real', () => {
  it('CA2: a mensagem é gravada e chega na hora para quem está na room', async () => {
    const author = await online(tokens.member);
    const reader = await online(tokens.admin);
    await emit(reader, 'group:join', { groupId });
    const received = new Promise<Message>((resolve) => reader.once('group-message:new', resolve));

    const ack = await emit<Message>(author, 'group-message:send', {
      groupId,
      content: 'Alguém tem Charizard?',
    });

    expect(ack).toMatchObject({
      data: { content: 'Alguém tem Charizard?', author: { id: ids.member } },
    });
    await expect(received).resolves.toMatchObject({ content: 'Alguém tem Charizard?' });
    const saved = await prisma.groupMessage.findFirstOrThrow({ where: { groupId } });
    expect(saved).toMatchObject({ contentType: 'TEXT', content: 'Alguém tem Charizard?' });
  });

  it('CA12: avisa uma vez por grupo, sem quem silenciou', async () => {
    const author = await online(tokens.member);
    await emit(author, 'group-message:send', { groupId, content: 'Primeira' });
    await emit(author, 'group-message:send', { groupId, content: 'Segunda' });

    const notices = await prisma.notification.findMany({
      where: { type: 'GROUP_MESSAGE', referenceLink: `/comunidades/${groupId}` },
      select: { userId: true },
    });

    expect(notices.map(({ userId }) => userId)).toEqual([ids.admin]);
  });

  it('CA6: conteúdo com telefone ou pagamento por fora é bloqueado e não é gravado', async () => {
    const author = await online(tokens.member);

    const ack = await emit(author, 'group-message:send', {
      groupId,
      content: 'chama no zap 11987654321',
    });

    expect(ack).toMatchObject({ error: 'MESSAGE_BLOCKED' });
    expect(await prisma.groupMessage.count({ where: { groupId } })).toBe(0);
  });

  it('CA11: mensagem com mais de 2.000 caracteres devolve VALIDATION_ERROR', async () => {
    const author = await online(tokens.member);

    const ack = await emit(author, 'group-message:send', { groupId, content: 'a'.repeat(2001) });

    expect(ack).toMatchObject({ error: 'VALIDATION_ERROR' });
  });

  it('CA7: no grupo suspenso, o membro lê, mas o envio é recusado', async () => {
    groupId = await createGroup('SUSPENDED');
    const author = await online(tokens.member);

    const history = await request(app).get(`${GROUPS}/${groupId}/messages`).set(as('member'));
    const ack = await emit(author, 'group-message:send', { groupId, content: 'Oi' });

    expect(history.status).toBe(200);
    expect(ack).toMatchObject({ error: 'GROUP_SUSPENDED' });
    expect(await prisma.groupMessage.count({ where: { groupId } })).toBe(0);
  });

  it('CA9: quem não é membro não entra na room nem envia', async () => {
    const outsider = await online(tokens.outsider);

    const join = await emit(outsider, 'group:join', { groupId });
    const send = await emit(outsider, 'group-message:send', { groupId, content: 'Oi' });

    expect(join).toMatchObject({ error: 'NOT_GROUP_MEMBER' });
    expect(send).toMatchObject({ error: 'NOT_GROUP_MEMBER' });
  });

  it('sair da room para de receber as mensagens', async () => {
    const author = await online(tokens.member);
    const reader = await online(tokens.admin);
    await emit(reader, 'group:join', { groupId });
    await emit(reader, 'group:leave', { groupId });
    const quiet = silence(reader, 'group-message:new');

    await emit(author, 'group-message:send', { groupId, content: 'Ninguém ouve' });

    await expect(quiet).resolves.toBe(true);
  });
});

describe('falha ao gravar', () => {
  let failingServer: AppSocketServer;
  let failingUrl: string;

  beforeAll(async () => {
    const server = createServer();
    failingServer = createSocketServer(server, {
      handlers: [
        createGroupChatSocketHandlers({
          assertCanRead: () => Promise.resolve(),
          send: () => Promise.reject(new Error('banco fora do ar')),
        }),
      ],
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    failingUrl = `http://localhost:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await failingServer.close();
  });

  it('CA3: nada é emitido e o ack devolve o erro', async () => {
    const socket = connect(failingUrl, {
      auth: { token: tokens.member },
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
    });
    clients.push(socket);
    await new Promise<void>((resolve) => socket.once('connect', resolve));
    await emit(socket, 'group:join', { groupId });
    const quiet = silence(socket, 'group-message:new');

    const ack = await emit(socket, 'group-message:send', { groupId, content: 'Oi' });

    expect(ack).toMatchObject({ error: 'INTERNAL_ERROR' });
    await expect(quiet).resolves.toBe(true);
  });
});
