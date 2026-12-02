import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

const app = createApp();
const MARKER = `busca-${crypto.randomUUID().slice(0, 8)}`;

type Person = 'ana' | 'bruno' | 'outsider';
const ids = {} as Record<Person, string>;
const tokens = {} as Record<Person, string>;
let groupId = '';
const messageIds: string[] = [];

interface Found {
  id: string;
  content: string;
  pinned: boolean;
  author: { id: string };
}

const as = (person: Person) => ({ Authorization: `Bearer ${tokens[person]}` });
const dataOf = <T>(res: request.Response) => (res.body as { data: T }).data;
const metaOf = <T>(res: request.Response) => (res.body as { meta: T }).meta;
const search = (query: Record<string, string | number>, person: Person = 'ana') =>
  request(app).get(`/api/v1/groups/${groupId}/messages/search`).set(as(person)).query(query);
const contentsOf = (res: request.Response) => dataOf<Found[]>(res).map(({ content }) => content);

async function createUser(key: Person) {
  const user = await prisma.user.create({
    data: {
      name: `Busca ${key} ${MARKER}`,
      email: `${MARKER}-${key}@cromocard.dev`,
      role: 'CUSTOMER',
    },
  });
  return user.id;
}

async function say(author: Person, content: string, extra: Record<string, unknown> = {}) {
  const message = await prisma.groupMessage.create({
    data: { groupId, authorId: ids[author], content, ...extra },
  });
  messageIds.push(message.id);
  return message.id;
}

beforeAll(async () => {
  for (const person of ['ana', 'bruno', 'outsider'] as Person[]) {
    ids[person] = await createUser(person);
    tokens[person] = signAccessToken({ id: ids[person], role: 'CUSTOMER' });
  }
  const group = await prisma.group.create({
    data: {
      name: `Busca ${MARKER}`,
      creatorId: ids.ana,
      accessType: 'OPEN',
      members: { create: [{ userId: ids.ana, role: 'ADMIN' }, { userId: ids.bruno }] },
    },
  });
  groupId = group.id;
  await say('ana', 'Alguém tem Charizard?');
  await say('bruno', 'Troco carta Pokémon por Magic');
  await say('bruno', 'Tenho um charizard holo', { pinned: true });
  await say('ana', 'charizard removido', { deletedAt: new Date() });
  for (let index = 1; index <= 60; index += 1) await say('ana', `Conversa ${index}`);
});

describe('GET /groups/:id/messages/search', () => {
  it('CA1: acha "charizard" sem diferenciar maiúsculas, da mais recente à mais antiga, com o total', async () => {
    const res = await search({ q: 'charizard' });

    expect(contentsOf(res)).toEqual(['Tenho um charizard holo', 'Alguém tem Charizard?']);
    expect(metaOf<{ total: number }>(res).total).toBe(2);
    expect(dataOf<Found[]>(res)[0]).toMatchObject({ pinned: true, author: { id: ids.bruno } });
  });

  it('CA9: ignora acentos ("pokemon" acha "Pokémon")', async () => {
    expect(contentsOf(await search({ q: 'pokemon' }))).toEqual(['Troco carta Pokémon por Magic']);
  });

  it('CA5: a mensagem removida não aparece', async () => {
    expect(contentsOf(await search({ q: 'removido' }))).toEqual([]);
  });

  it('CA4: sem resultado devolve lista vazia e total 0', async () => {
    const res = await search({ q: 'zzzz' });

    expect(dataOf<Found[]>(res)).toEqual([]);
    expect(metaOf<{ total: number; nextCursor: null }>(res)).toEqual({
      total: 0,
      nextCursor: null,
    });
  });

  it('CA8: filtra pelo autor e recusa termo de 1 caractere', async () => {
    const byAna = await search({ q: 'charizard', authorId: ids.ana });
    const short = await search({ q: 'c' });

    expect(contentsOf(byAna)).toEqual(['Alguém tem Charizard?']);
    expect(short.status).toBe(400);
  });

  it('pagina pelo cursor', async () => {
    const first = await search({ q: 'conversa', limit: 50 });
    const { nextCursor, total } = metaOf<{ nextCursor: string; total: number }>(first);
    const second = await search({ q: 'conversa', limit: 50, cursor: nextCursor });

    expect(total).toBe(60);
    expect(dataOf<Found[]>(first)).toHaveLength(50);
    expect(contentsOf(second)).toHaveLength(10);
    expect(metaOf<{ nextCursor: null }>(second).nextCursor).toBeNull();
  });

  it('CA6: sem login 401 e não membro 403', async () => {
    const anonymous = await request(app)
      .get(`/api/v1/groups/${groupId}/messages/search`)
      .query({ q: 'oi' });
    const outsider = await search({ q: 'charizard' }, 'outsider');

    expect([anonymous.status, outsider.status]).toEqual([401, 403]);
  });
});

describe('GET /groups/:id/messages/:messageId/context', () => {
  const context = (messageId: string) =>
    request(app).get(`/api/v1/groups/${groupId}/messages/${messageId}/context`).set(as('ana'));

  it('CA10: devolve 25 antes e 25 depois da mensagem, em ordem cronológica, com os cursores', async () => {
    const target = messageIds[34] as string;

    const res = await context(target);
    const items = dataOf<Found[]>(res);
    const meta = metaOf<{ olderCursor: string | null; newerCursor: string | null }>(res);

    expect(items).toHaveLength(51);
    expect(items[25]?.id).toBe(target);
    expect(items.map(({ id }) => id)).toEqual([...items.map(({ id }) => id)].sort());
    expect(meta.olderCursor).toBe(items[0]?.id);
    expect(meta.newerCursor).toBe(items.at(-1)?.id);
  });

  it('perto do começo não tem cursor das anteriores; mensagem de outro grupo responde 404', async () => {
    const res = await context(messageIds[0] as string);
    const missing = await context(crypto.randomUUID());

    expect(metaOf<{ olderCursor: null }>(res).olderCursor).toBeNull();
    expect(dataOf<Found[]>(res)[0]?.content).toBe('Alguém tem Charizard?');
    expect(missing.status).toBe(404);
  });

  it('perto da mais recente não tem cursor das posteriores; a removida responde 404', async () => {
    const newest = messageIds.at(-1) as string;

    const res = await context(newest);
    const removed = await context(messageIds[3] as string);

    expect(metaOf<{ newerCursor: null }>(res).newerCursor).toBeNull();
    expect(dataOf<Found[]>(res).at(-1)?.id).toBe(newest);
    expect(removed.status).toBe(404);
  });
});
