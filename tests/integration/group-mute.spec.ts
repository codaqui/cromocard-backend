import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import { groupsService } from '@/domains/community/groups/groups.module';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

const app = createApp();
const MARKER = `silenciar-${crypto.randomUUID().slice(0, 8)}`;
const UNKNOWN_ID = '0199a000-0000-7000-8000-000000000099';
const HOUR = 60 * 60 * 1000;

const ids = {} as Record<'member' | 'outsider' | 'group', string>;
const tokens = {} as Record<'member' | 'outsider', string>;

interface MuteState {
  mutedUntil: string | null;
  untilReactivated: boolean;
}

const as = (token: string) => ({ Authorization: `Bearer ${token}` });
const muteUrl = (groupId = ids.group) => `/api/v1/groups/${groupId}/mute`;
const dataOf = (res: request.Response) => (res.body as { data: MuteState }).data;
const errorOf = (res: request.Response) => (res.body as { error: string }).error;
const mute = (period: string, token = tokens.member) =>
  request(app).put(muteUrl()).set(as(token)).send({ period });
const storedMutedUntil = async () =>
  (
    await prisma.groupMember.findFirstOrThrow({
      where: { groupId: ids.group, userId: ids.member },
    })
  ).mutedUntil;

async function createUser(key: string) {
  const user = await prisma.user.create({
    data: { name: `Silenciar ${key}`, email: `${MARKER}-${key}@cromocard.dev`, role: 'CUSTOMER' },
  });
  return user.id;
}

beforeAll(async () => {
  const [member, outsider] = await Promise.all([createUser('membro'), createUser('fora')]);
  const group = await prisma.group.create({
    data: { creatorId: member, name: MARKER, accessType: 'OPEN' },
  });
  await prisma.groupMember.create({ data: { groupId: group.id, userId: member } });
  Object.assign(ids, { member, outsider, group: group.id });
  Object.assign(tokens, {
    member: signAccessToken({ id: member, role: 'CUSTOMER' }),
    outsider: signAccessToken({ id: outsider, role: 'CUSTOMER' }),
  });
});

afterAll(async () => {
  await prisma.groupMember.deleteMany({ where: { groupId: ids.group } });
  await prisma.group.deleteMany({ where: { id: ids.group } });
  await prisma.user.deleteMany({ where: { email: { startsWith: MARKER } } });
});

describe('Silenciar notificações de grupo (CCD041)', () => {
  it('CA5: sem token, as três rotas respondem 401', async () => {
    const responses = await Promise.all([
      request(app).get(muteUrl()),
      request(app).put(muteUrl()).send({ period: 'ONE_HOUR' }),
      request(app).delete(muteUrl()),
    ]);

    expect(responses.map(({ status }) => status)).toEqual([401, 401, 401]);
  });

  it('CA5: quem não é membro recebe 403 NOT_GROUP_MEMBER', async () => {
    const res = await mute('ONE_HOUR', tokens.outsider);

    expect(res.status).toBe(403);
    expect(errorOf(res)).toBe('NOT_GROUP_MEMBER');
  });

  it('grupo inexistente responde 404 GROUP_NOT_FOUND', async () => {
    const res = await request(app).get(muteUrl(UNKNOWN_ID)).set(as(tokens.member));

    expect(res.status).toBe(404);
    expect(errorOf(res)).toBe('GROUP_NOT_FOUND');
  });

  it('período fora da lista responde 400', async () => {
    expect((await mute('ONE_MONTH')).status).toBe(400);
  });

  it('CA1: 8 horas grava agora + 8 h e tira o membro dos avisos', async () => {
    const before = Date.now();
    const res = await mute('EIGHT_HOURS');

    expect(res.status).toBe(200);
    const until = (await storedMutedUntil())?.getTime() ?? 0;
    expect(until - before).toBeGreaterThanOrEqual(8 * HOUR);
    expect(until - before).toBeLessThan(8 * HOUR + 60_000);
    expect(await groupsService.notifiableMembers(ids.group, [ids.member])).toEqual([]);
  });

  it('CA2: "até eu reativar" grava a data distante e o GET mostra o estado', async () => {
    await mute('UNTIL_REACTIVATED');
    const res = await request(app).get(muteUrl()).set(as(tokens.member));

    expect(dataOf(res)).toEqual({ mutedUntil: '9999-12-31T23:59:59.000Z', untilReactivated: true });
  });

  it('CA3: com o prazo vencido, o membro volta aos avisos e o indicador some', async () => {
    await prisma.groupMember.updateMany({
      where: { groupId: ids.group, userId: ids.member },
      data: { mutedUntil: new Date(Date.now() - HOUR) },
    });

    const res = await request(app).get(muteUrl()).set(as(tokens.member));

    expect(dataOf(res).mutedUntil).toBeNull();
    expect(await groupsService.notifiableMembers(ids.group, [ids.member])).toEqual([ids.member]);
  });

  it('CA4: reativar responde 204 e zera muted_until', async () => {
    await mute('ONE_WEEK');

    const res = await request(app).delete(muteUrl()).set(as(tokens.member));

    expect(res.status).toBe(204);
    expect(await storedMutedUntil()).toBeNull();
    expect(await groupsService.notifiableMembers(ids.group, [ids.member])).toEqual([ids.member]);
  });
});
