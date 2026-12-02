import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import { groupMuteService } from '@/domains/community/groups/groups.module';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

const app = createApp();
const MARKER = `silenciar-${crypto.randomUUID().slice(0, 8)}`;
const UNKNOWN_ID = '0199a000-0000-7000-8000-000000000099';
const HOUR = 60 * 60 * 1000;

const ids = {} as Record<
  'member' | 'outsider' | 'group' | 'otherGroup' | 'deletedGroup' | 'suspendedGroup',
  string
>;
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
  const [otherGroup, deletedGroup, suspendedGroup] = await Promise.all(
    [{}, { deletedAt: new Date() }, { status: 'SUSPENDED' as const }].map((extra) =>
      prisma.group.create({
        data: { creatorId: member, name: MARKER, accessType: 'OPEN', ...extra },
      }),
    ),
  );
  await prisma.groupMember.createMany({
    data: [
      { groupId: otherGroup!.id, userId: outsider },
      { groupId: otherGroup!.id, userId: member, deletedAt: new Date() },
      { groupId: deletedGroup!.id, userId: member },
      { groupId: suspendedGroup!.id, userId: member },
    ],
  });
  Object.assign(ids, {
    member,
    outsider,
    group: group.id,
    otherGroup: otherGroup!.id,
    deletedGroup: deletedGroup!.id,
    suspendedGroup: suspendedGroup!.id,
  });
  Object.assign(tokens, {
    member: signAccessToken({ id: member, role: 'CUSTOMER' }),
    outsider: signAccessToken({ id: outsider, role: 'CUSTOMER' }),
  });
});

afterAll(async () => {
  const groupIds = { in: [ids.group, ids.otherGroup, ids.deletedGroup, ids.suspendedGroup] };
  await prisma.groupMember.deleteMany({ where: { groupId: groupIds } });
  await prisma.group.deleteMany({ where: { id: groupIds } });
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

  it('R1: membro de outro grupo recebe 403 nas três rotas', async () => {
    const responses = await Promise.all([
      request(app).get(muteUrl()).set(as(tokens.outsider)),
      request(app).put(muteUrl()).set(as(tokens.outsider)).send({ period: 'ONE_HOUR' }),
      request(app).delete(muteUrl()).set(as(tokens.outsider)),
    ]);

    expect(responses.map(({ status }) => status)).toEqual([403, 403, 403]);
  });

  it('R1: quem saiu do grupo recebe 403 e o silêncio antigo não muda', async () => {
    const res = await mute('ONE_HOUR');
    const left = await request(app)
      .put(muteUrl(ids.otherGroup))
      .set(as(tokens.member))
      .send({ period: 'ONE_HOUR' });

    expect(res.status).toBe(200);
    expect([left.status, errorOf(left)]).toEqual([403, 'NOT_GROUP_MEMBER']);
  });

  it('grupo excluído ou suspenso responde 404 GROUP_NOT_FOUND', async () => {
    const responses = await Promise.all(
      [ids.deletedGroup, ids.suspendedGroup].map((groupId) =>
        request(app).get(muteUrl(groupId)).set(as(tokens.member)),
      ),
    );

    expect(responses.map(({ status }) => status)).toEqual([404, 404]);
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
    expect(await groupMuteService.notifiableMembers(ids.group, [ids.member])).toEqual([]);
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
    expect(await groupMuteService.notifiableMembers(ids.group, [ids.member])).toEqual([ids.member]);
  });

  it('CA4: reativar responde 204 e zera muted_until', async () => {
    await mute('ONE_WEEK');

    const res = await request(app).delete(muteUrl()).set(as(tokens.member));

    expect(res.status).toBe(204);
    expect(await storedMutedUntil()).toBeNull();
    expect(await groupMuteService.notifiableMembers(ids.group, [ids.member])).toEqual([ids.member]);
  });
});
