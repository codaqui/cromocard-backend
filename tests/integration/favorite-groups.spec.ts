import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

const app = createApp();
const FAVORITES = '/api/v1/me/favorites';
const MARKER = `favoritos-grupos-${crypto.randomUUID().slice(0, 8)}`;
const UNKNOWN_ID = '0199a000-0000-7000-8000-000000000098';
const DAY = 24 * 60 * 60 * 1000;

interface FavoriteGroup {
  id: string;
  favoritedAt: string;
  group: { id: string; name: string; memberCount: number };
  muted: boolean;
}

interface Account {
  id: string;
  token: string;
}

type GroupKey =
  'trocas' | 'pokemon' | 'magic' | 'warned' | 'foreign' | 'foreignSuspended' | 'deleted';
type UserKey = 'member' | 'outsider' | 'crowd' | 'counter';

const groupIds = {} as Record<GroupKey, string>;
const users = {} as Record<UserKey, Account>;

const dataOf = <T>(res: request.Response) => (res.body as { data: T }).data;
const errorOf = (res: request.Response) => (res.body as { error: string }).error;
const as = (token: string) => ({ Authorization: `Bearer ${token}` });
const named = (name: string) => `${name} ${MARKER}`;

const favoriteGroup = (groupId: string, token = users.member.token) =>
  request(app).put(`${FAVORITES}/groups/${groupId}`).set(as(token));
const unfavoriteGroup = (groupId: string, token = users.member.token) =>
  request(app).delete(`${FAVORITES}/groups/${groupId}`).set(as(token));
const stateOf = async (groupId: string, token = users.member.token) =>
  dataOf(await request(app).get(`${FAVORITES}/groups/${groupId}`).set(as(token)));
const listGroups = (query: Record<string, string> = {}, token = users.member.token) =>
  request(app).get(`${FAVORITES}/groups`).set(as(token)).query(query);
const namesOf = (res: request.Response) =>
  dataOf<FavoriteGroup[]>(res).map(({ group }) => group.name);
const metaOf = (res: request.Response) => (res.body as { meta: unknown }).meta;
const summaryOf = async (token = users.member.token) =>
  dataOf(await request(app).get(`${FAVORITES}/summary`).set(as(token)));
const savedRows = (groupId: string, userId = users.member.id) =>
  prisma.favorite.findMany({ where: { userId, groupId } });

async function signIn(key: UserKey) {
  const { id } = await prisma.user.create({
    data: { name: `Favoritos ${key}`, email: `${MARKER}-${key}@cromocard.dev`, role: 'CUSTOMER' },
  });
  users[key] = { id, token: signAccessToken({ id, role: 'CUSTOMER' }) };
}

async function createGroup(name: string, extra: { status?: 'WARNED' | 'SUSPENDED' } = {}) {
  const group = await prisma.group.create({
    data: { name: named(name), creatorId: users.outsider.id, accessType: 'OPEN', ...extra },
  });
  return group.id;
}

const join = (
  groupId: string,
  userId: string,
  extra: { mutedUntil?: Date; deletedAt?: Date } = {},
) => prisma.groupMember.create({ data: { groupId, userId, ...extra } });

const setMembership = (groupId: string, userId: string, deletedAt: Date | null) =>
  prisma.groupMember.update({
    where: { groupId_userId: { groupId, userId } },
    data: { deletedAt },
  });

const saveFavorite = (groupId: string, userId = users.member.id, createdAt = new Date()) =>
  prisma.favorite.create({ data: { userId, type: 'GROUP', groupId, createdAt } });

async function createGroups() {
  Object.assign(groupIds, {
    trocas: await createGroup('Trocas da Copa 2026'),
    pokemon: await createGroup('Mestres Pokémon'),
    magic: await createGroup('Veteranos do Magic', { status: 'SUSPENDED' }),
    warned: await createGroup('Grupo Advertido', { status: 'WARNED' }),
    foreign: await createGroup('Grupo Alheio'),
    foreignSuspended: await createGroup('Alheio Suspenso', { status: 'SUSPENDED' }),
    deleted: await createGroup('Grupo Excluído'),
  });
  await prisma.group.update({ where: { id: groupIds.deleted }, data: { deletedAt: new Date() } });
}

async function joinGroups() {
  const { member, outsider, crowd } = users;
  await join(groupIds.trocas, member.id);
  await join(groupIds.trocas, crowd.id);
  await join(groupIds.trocas, outsider.id, { deletedAt: new Date() });
  await join(groupIds.pokemon, member.id, { mutedUntil: new Date(Date.now() + 7 * DAY) });
  await join(groupIds.magic, member.id);
  await join(groupIds.warned, member.id, { mutedUntil: new Date(Date.now() - DAY) });
  await join(groupIds.deleted, member.id);
  await join(groupIds.foreign, crowd.id);
  await join(groupIds.foreignSuspended, crowd.id);
}

beforeAll(async () => {
  await signIn('outsider');
  await Promise.all([signIn('member'), signIn('crowd'), signIn('counter')]);
  await createGroups();
  await joinGroups();
});

afterAll(async () => {
  const markedUsers = { email: { startsWith: MARKER } };
  await prisma.favorite.deleteMany({ where: { user: markedUsers } });
  await prisma.groupMember.deleteMany({ where: { user: markedUsers } });
  await prisma.group.deleteMany({ where: { name: { endsWith: MARKER } } });
  await prisma.card.deleteMany({ where: { name: { endsWith: MARKER } } });
  await prisma.user.deleteMany({ where: markedUsers });
});

describe('Favoritar grupo (CCD057)', () => {
  it('CA5: sem token, as rotas de grupo respondem 401', async () => {
    const responses = await Promise.all([
      request(app).put(`${FAVORITES}/groups/${groupIds.trocas}`),
      request(app).get(`${FAVORITES}/groups/${groupIds.trocas}`),
      request(app).delete(`${FAVORITES}/groups/${groupIds.trocas}`),
      request(app).get(`${FAVORITES}/groups`),
    ]);

    expect(responses.map(({ status }) => status)).toEqual([401, 401, 401, 401]);
  });

  it('o administrador recebe 403 FORBIDDEN nas rotas de grupo, mesmo sendo membro, e nada é gravado', async () => {
    const admin = as(signAccessToken({ id: users.member.id, role: 'ADMIN' }));
    const responses = await Promise.all([
      request(app).put(`${FAVORITES}/groups/${groupIds.trocas}`).set(admin),
      request(app).get(`${FAVORITES}/groups/${groupIds.trocas}`).set(admin),
      request(app).delete(`${FAVORITES}/groups/${groupIds.trocas}`).set(admin),
      request(app).get(`${FAVORITES}/groups`).set(admin),
    ]);

    expect(responses.map(({ status }) => status)).toEqual([403, 403, 403, 403]);
    expect(new Set(responses.map(errorOf))).toEqual(new Set(['FORBIDDEN']));
    expect(await savedRows(groupIds.trocas)).toEqual([]);
  });

  it('CA1: o membro favorita o grupo, grava type GROUP só com o group_id e o estado vira favoritado', async () => {
    expect(await stateOf(groupIds.trocas)).toEqual({ favorited: false });

    const res = await favoriteGroup(groupIds.trocas);

    expect(res.status).toBe(200);
    expect(dataOf(res)).toEqual({ favorited: true });
    expect(await savedRows(groupIds.trocas)).toMatchObject([
      { type: 'GROUP', cardId: null, albumId: null, deletedAt: null },
    ]);
    expect(await stateOf(groupIds.trocas)).toEqual({ favorited: true });
  });

  it('CA3: duas chamadas ao mesmo tempo deixam um só favorito ativo do grupo', async () => {
    const responses = await Promise.all([
      favoriteGroup(groupIds.pokemon),
      favoriteGroup(groupIds.pokemon),
    ]);

    expect(responses.map((res) => dataOf(res))).toEqual([{ favorited: true }, { favorited: true }]);
    expect(await savedRows(groupIds.pokemon)).toHaveLength(1);
  });

  it('CA4, CA2 e CA3: o grupo WARNED grava; remover preenche o deleted_at e favoritar de novo cria outra linha', async () => {
    expect((await favoriteGroup(groupIds.warned)).status).toBe(200);

    expect((await unfavoriteGroup(groupIds.warned)).status).toBe(204);
    expect((await unfavoriteGroup(groupIds.warned)).status).toBe(204);
    expect(await stateOf(groupIds.warned)).toEqual({ favorited: false });
    expect(namesOf(await listGroups())).not.toContain(named('Grupo Advertido'));
    await favoriteGroup(groupIds.warned);

    const rows = await savedRows(groupIds.warned);
    expect(rows).toHaveLength(2);
    expect(rows.filter(({ deletedAt }) => deletedAt === null)).toHaveLength(1);
  });

  it('CA4: o grupo suspenso responde 422 GROUP_UNAVAILABLE e nada é gravado', async () => {
    const res = await favoriteGroup(groupIds.magic);

    expect(res.status).toBe(422);
    expect(res.body).toEqual({
      error: 'GROUP_UNAVAILABLE',
      message: 'Este grupo não está disponível para ser favoritado.',
    });
    expect(await savedRows(groupIds.magic)).toEqual([]);
  });

  it('CA4: o grupo excluído ou inexistente responde 404 GROUP_NOT_FOUND e nada é gravado', async () => {
    const responses = await Promise.all([
      favoriteGroup(groupIds.deleted),
      favoriteGroup(UNKNOWN_ID),
    ]);

    expect(responses.map(({ status }) => status)).toEqual([404, 404]);
    expect(responses.map(errorOf)).toEqual(['GROUP_NOT_FOUND', 'GROUP_NOT_FOUND']);
    expect(await savedRows(groupIds.deleted)).toEqual([]);
  });

  it('CA9: quem nunca entrou ou saiu do grupo recebe 403 NOT_GROUP_MEMBER e nada é gravado', async () => {
    const [never, left] = await Promise.all([
      favoriteGroup(groupIds.foreign),
      favoriteGroup(groupIds.trocas, users.outsider.token),
    ]);

    expect([never.status, left.status]).toEqual([403, 403]);
    expect([errorOf(never), errorOf(left)]).toEqual(['NOT_GROUP_MEMBER', 'NOT_GROUP_MEMBER']);
    expect(await savedRows(groupIds.foreign)).toEqual([]);
    expect(await savedRows(groupIds.trocas, users.outsider.id)).toEqual([]);
  });

  it('CA9: a API recusa na ordem 404 → 403 → 422', async () => {
    const [deletedForOutsider, suspendedForOutsider] = await Promise.all([
      favoriteGroup(groupIds.deleted, users.outsider.token),
      favoriteGroup(groupIds.foreignSuspended),
    ]);

    expect(errorOf(deletedForOutsider)).toBe('GROUP_NOT_FOUND');
    expect(errorOf(suspendedForOutsider)).toBe('NOT_GROUP_MEMBER');
  });

  it('CA6 e CA11: lista do mais recente ao mais antigo, com os membros ativos e o silêncio de quem lista', async () => {
    const res = await listGroups();

    expect(res.status).toBe(200);
    const [trocasRow] = await prisma.favorite.findMany({
      where: { userId: users.member.id, groupId: groupIds.trocas },
    });
    expect(dataOf<FavoriteGroup[]>(res).map(({ group, muted }) => [group.name, muted])).toEqual([
      [named('Grupo Advertido'), false],
      [named('Mestres Pokémon'), true],
      [named('Trocas da Copa 2026'), false],
    ]);
    expect(dataOf<FavoriteGroup[]>(res)[2]).toEqual({
      id: trocasRow?.id,
      favoritedAt: trocasRow?.createdAt.toISOString(),
      group: { id: groupIds.trocas, name: named('Trocas da Copa 2026'), memberCount: 2 },
      muted: false,
    });
    expect(metaOf(res)).toEqual({ page: 1, pageSize: 20, total: 3, totalPages: 1 });
  });

  it('CA13: a busca ignora maiúsculas e acentos, escapa o curinga e não acha o que não está nos favoritos', async () => {
    const [byAccent, byCase, wildcard, notFavorited] = await Promise.all([
      listGroups({ q: 'pokemon' }),
      listGroups({ q: 'TROCAS DA COPA' }),
      listGroups({ q: '%' }),
      listGroups({ q: 'Alheio' }),
    ]);

    expect(namesOf(byAccent)).toEqual([named('Mestres Pokémon')]);
    expect(namesOf(byCase)).toEqual([named('Trocas da Copa 2026')]);
    expect(namesOf(wildcard)).toEqual([]);
    expect(dataOf(notFavorited)).toEqual([]);
    expect(metaOf(notFavorited)).toMatchObject({ total: 0 });
  });

  it('CA10: o grupo suspenso continua na lista e no resumo, e o excluído some dos dois', async () => {
    await saveFavorite(groupIds.magic);
    await saveFavorite(groupIds.deleted);

    const [res, summary] = await Promise.all([listGroups(), summaryOf()]);

    expect(namesOf(res)).toContain(named('Veteranos do Magic'));
    expect(namesOf(res)).not.toContain(named('Grupo Excluído'));
    expect(summary).toEqual({ cards: 0, albums: 0, groups: 4, total: 4 });
  });

  it('CA10: quem sai do grupo deixa de vê-lo, o favorito continua sem deleted_at e volta quando a pessoa entra de novo', async () => {
    await setMembership(groupIds.pokemon, users.member.id, new Date());
    const [afterLeaving, summaryAfterLeaving] = await Promise.all([listGroups(), summaryOf()]);
    const rows = await savedRows(groupIds.pokemon);
    await setMembership(groupIds.pokemon, users.member.id, null);

    expect(namesOf(afterLeaving)).not.toContain(named('Mestres Pokémon'));
    expect(summaryAfterLeaving).toMatchObject({ groups: 3 });
    expect(rows).toMatchObject([{ deletedAt: null }]);
    expect(await stateOf(groupIds.pokemon)).toEqual({ favorited: true });
    expect(namesOf(await listGroups())).toContain(named('Mestres Pokémon'));
  });

  it('CA12: com 2 cartas, 3 grupos de que é membro e 1 de que saiu, o resumo mostra 3 grupos e 5 itens', async () => {
    const { counter } = users;
    for (const groupId of [groupIds.trocas, groupIds.pokemon, groupIds.warned, groupIds.magic]) {
      await join(groupId, counter.id);
      await saveFavorite(groupId, counter.id);
    }
    await setMembership(groupIds.magic, counter.id, new Date());
    for (const name of ['Pikachu', 'Charizard']) {
      const card = await prisma.card.create({ data: { name: named(name), number: name } });
      await request(app).put(`${FAVORITES}/cards/${card.id}`).set(as(counter.token));
    }

    const [summary, res] = await Promise.all([
      summaryOf(counter.token),
      listGroups({}, counter.token),
    ]);

    expect(summary).toEqual({ cards: 2, albums: 0, groups: 3, total: 5 });
    expect(metaOf(res)).toMatchObject({ total: 3 });
  });

  it('CA15: com 25 grupos favoritados, a primeira página traz os 20 mais recentes e a segunda os 5 restantes', async () => {
    const { crowd } = users;
    const names = Array.from(
      { length: 25 },
      (_, index) => `Página ${String(index + 1).padStart(2, '0')}`,
    );
    for (const [index, name] of names.entries()) {
      const groupId = await createGroup(name);
      await join(groupId, crowd.id);
      await saveFavorite(groupId, crowd.id, new Date(Date.now() - (25 - index) * 60_000));
    }

    const [first, second] = await Promise.all([
      listGroups({}, crowd.token),
      listGroups({ page: '2' }, crowd.token),
    ]);

    expect(namesOf(first)).toEqual(names.slice(5).reverse().map(named));
    expect(metaOf(first)).toEqual({ page: 1, pageSize: 20, total: 25, totalPages: 2 });
    expect(namesOf(second)).toEqual(names.slice(0, 5).reverse().map(named));
  });
});
