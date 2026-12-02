import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import type pg from 'pg';
import { io as connect, type Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app';
import { groupChatSocketHandlers } from '@/domains/community/group-messages/group-messages.module';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';
import { closeSocketEmitter, createNotifyPool, createPostgresAdapter } from '@/lib/socket-emitter';
import { groupRoom } from '@/socket/socket-rooms';
import { createSocketServer } from '@/socket/socket-server';
import type { AckResponse, AppSocketServer } from '@/socket/socket.types';

const app = createApp();
const GROUPS = '/api/v1/groups';
const MARKER = `rooms-${crypto.randomUUID().slice(0, 8)}`;

type Person = 'admin' | 'member';
const ids = {} as Record<Person, string>;
const tokens = {} as Record<Person, string>;
const clients: ClientSocket[] = [];
let httpServer: HttpServer;
let io: AppSocketServer;
let pool: pg.Pool;
let url: string;

const as = (person: Person) => ({ Authorization: `Bearer ${tokens[person]}` });

async function createUser(key: Person) {
  const user = await prisma.user.create({
    data: {
      name: `Rooms ${key} ${MARKER}`,
      email: `${MARKER}-${key}@cromocard.dev`,
      role: 'CUSTOMER',
    },
  });
  return user.id;
}

async function createGroup() {
  const group = await prisma.group.create({
    data: {
      name: `Rooms ${MARKER}`,
      creatorId: ids.admin,
      accessType: 'OPEN',
      members: { create: [{ userId: ids.admin, role: 'ADMIN' }, { userId: ids.member }] },
    },
  });
  return group.id;
}

async function joinedSocket(person: Person, groupId: string): Promise<ClientSocket> {
  const socket = connect(url, {
    auth: { token: tokens[person] },
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
  });
  clients.push(socket);
  await new Promise<void>((resolve) => socket.once('connect', resolve));
  await new Promise<AckResponse<unknown>>((resolve) => {
    socket.emit('group:join', { groupId }, resolve);
  });
  return socket;
}

async function membersInRoom(groupId: string): Promise<string[]> {
  const sockets = await io.local.in(groupRoom(groupId)).fetchSockets();
  return sockets.map(({ data }) => data.user.id).sort();
}

beforeAll(async () => {
  for (const person of ['admin', 'member'] as Person[]) {
    ids[person] = await createUser(person);
    tokens[person] = signAccessToken({ id: ids[person], role: 'CUSTOMER' });
  }
  pool = createNotifyPool();
  httpServer = createServer();
  io = createSocketServer(httpServer, {
    handlers: [groupChatSocketHandlers],
    adapter: createPostgresAdapter(pool),
  });
  await new Promise<void>((resolve) => httpServer.listen(0, resolve));
  url = `http://localhost:${(httpServer.address() as AddressInfo).port}`;
});

afterAll(async () => {
  clients.forEach((socket) => socket.disconnect());
  await new Promise<void>((resolve) => void io.close(() => resolve()));
  await Promise.all([pool.end(), closeSocketEmitter()]);
});

describe('saída da room do chat do grupo pelo emitter da api (ADR-075)', () => {
  it('CCD043 CA5: o membro removido sai da room na hora', async () => {
    const groupId = await createGroup();
    await joinedSocket('member', groupId);
    expect(await membersInRoom(groupId)).toEqual([ids.member]);

    const res = await request(app)
      .delete(`${GROUPS}/${groupId}/members/${ids.member}`)
      .set(as('admin'));

    expect(res.status).toBe(204);
    await vi.waitFor(async () => {
      expect(await membersInRoom(groupId)).toEqual([]);
    });
  });

  it('CCD044 CA13: quem sai do grupo deixa a room', async () => {
    const groupId = await createGroup();
    await joinedSocket('member', groupId);
    await joinedSocket('admin', groupId);

    const res = await request(app).post(`${GROUPS}/${groupId}/leave`).set(as('member'));

    expect(res.status).toBe(204);
    await vi.waitFor(async () => {
      expect(await membersInRoom(groupId)).toEqual([ids.admin]);
    });
  });

  it('CCD043 CA8: excluir o grupo tira todos da room', async () => {
    const groupId = await createGroup();
    await joinedSocket('member', groupId);
    await joinedSocket('admin', groupId);

    const res = await request(app).delete(`${GROUPS}/${groupId}`).set(as('admin'));

    expect(res.status).toBe(204);
    await vi.waitFor(async () => {
      expect(await membersInRoom(groupId)).toEqual([]);
    });
  });
});
