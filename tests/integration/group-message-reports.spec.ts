import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

const app = createApp();
const QUEUE_PAGE_SIZE = 100;
const MARKER = `denmsg-${crypto.randomUUID().slice(0, 8)}`;

type Person = 'admin' | 'author' | 'reporter' | 'other' | 'outsider' | 'moderator';
const ids = {} as Record<Person, string>;
const tokens = {} as Record<Person, string>;
let groupId = '';
let messageId = '';

const as = (person: Person) => ({ Authorization: `Bearer ${tokens[person]}` });
const errorOf = (res: request.Response) => (res.body as { error: string }).error;
const reportUrl = (message = messageId, group = groupId) =>
  `/api/v1/groups/${group}/messages/${message}/reports`;
const report = (person: Person, body: Record<string, unknown>, message = messageId) =>
  request(app).post(reportUrl(message)).set(as(person)).send(body);

async function createUser(key: Person) {
  const role = key === 'moderator' ? 'ADMIN' : 'CUSTOMER';
  const user = await prisma.user.create({
    data: { name: `Den ${key} ${MARKER}`, email: `${MARKER}-${key}@cromocard.dev`, role },
  });
  return user.id;
}

beforeAll(async () => {
  for (const person of [
    'admin',
    'author',
    'reporter',
    'other',
    'outsider',
    'moderator',
  ] as Person[]) {
    ids[person] = await createUser(person);
    tokens[person] = signAccessToken({
      id: ids[person],
      role: person === 'moderator' ? 'ADMIN' : 'CUSTOMER',
    });
  }
});

beforeEach(async () => {
  const group = await prisma.group.create({
    data: {
      name: `Denúncias ${MARKER}`,
      creatorId: ids.admin,
      accessType: 'OPEN',
      members: {
        create: [
          { userId: ids.admin, role: 'ADMIN' },
          { userId: ids.author },
          { userId: ids.reporter },
          { userId: ids.other },
        ],
      },
    },
  });
  groupId = group.id;
  const message = await prisma.groupMessage.create({
    data: { groupId, authorId: ids.author, content: 'Paga por fora que sai mais barato' },
  });
  messageId = message.id;
});

describe('POST /groups/:id/messages/:messageId/reports', () => {
  it('CA1: grava a denúncia pendente e avisa os administradores do grupo sem dizer quem denunciou', async () => {
    const res = await report('reporter', {
      reason: 'SCAM_OR_OFF_PLATFORM_PAYMENT',
      description: 'Pediu pagamento fora da plataforma',
    });

    expect(res.status).toBe(201);
    expect((res.body as { data: { status: string } }).data.status).toBe('PENDING');
    const saved = await prisma.report.findFirstOrThrow({ where: { groupMessageId: messageId } });
    expect(saved).toMatchObject({
      targetType: 'GROUP_MESSAGE',
      reporterId: ids.reporter,
      reason: 'SCAM_OR_OFF_PLATFORM_PAYMENT',
      description: 'Pediu pagamento fora da plataforma',
      status: 'PENDING',
    });
    const notice = await prisma.notification.findFirstOrThrow({
      where: { userId: ids.admin, type: 'GROUP_MESSAGE_REPORTED' },
    });
    expect(notice.message).not.toContain('Den reporter');
  });

  it('CA3: sem descrição grava description nula', async () => {
    await report('reporter', { reason: 'SPAM' });

    const saved = await prisma.report.findFirstOrThrow({ where: { groupMessageId: messageId } });
    expect(saved.description).toBeNull();
  });

  it('CA2 e CA10: sem motivo, motivo desconhecido, descrição longa ou OTHER sem descrição respondem 400', async () => {
    const responses = await Promise.all([
      report('reporter', {}),
      report('reporter', { reason: 'MEME' }),
      report('reporter', { reason: 'SPAM', description: 'a'.repeat(501) }),
      report('reporter', { reason: 'OTHER' }),
    ]);

    expect(responses.map(({ status }) => status)).toEqual([400, 400, 400, 400]);
    expect(await prisma.report.count({ where: { groupMessageId: messageId } })).toBe(0);
  });

  it('CA9: não denuncia a própria mensagem nem duas vezes; outro membro denuncia a mesma', async () => {
    const own = await report('author', { reason: 'SPAM' });
    await report('reporter', { reason: 'SPAM' });
    const again = await report('reporter', { reason: 'HARASSMENT_OR_HATE' });
    const other = await report('other', { reason: 'OTHER', description: 'Mensagem suspeita' });

    expect([errorOf(own), errorOf(again)]).toEqual([
      'CANNOT_REPORT_OWN_MESSAGE',
      'ALREADY_REPORTED',
    ]);
    expect(other.status).toBe(201);
    expect(await prisma.report.count({ where: { groupMessageId: messageId } })).toBe(2);
  });

  it('CA6: sem login 401, não membro 403 e mensagem de outro grupo 404', async () => {
    const anonymous = await request(app).post(reportUrl()).send({ reason: 'SPAM' });
    const outsider = await report('outsider', { reason: 'SPAM' });
    const missing = await report('reporter', { reason: 'SPAM' }, crypto.randomUUID());

    expect([anonymous.status, outsider.status, missing.status]).toEqual([401, 403, 404]);
    expect(errorOf(missing)).toBe('GROUP_MESSAGE_NOT_FOUND');
  });

  it('CA4: a denúncia aparece pendente na fila de mensagens denunciadas da moderação', async () => {
    const created = await report('reporter', { reason: 'COUNTERFEIT_CARD' });
    const { id } = (created.body as { data: { id: string } }).data;

    const res = await request(app)
      .get('/api/v1/admin/community/reports')
      .set(as('moderator'))
      .query({ pageSize: 100 });

    const items = (res.body as { data: { id: string; reason: string; origin: string }[] }).data;
    expect(items.find((item) => item.id === id)).toMatchObject({
      reason: 'COUNTERFEIT_CARD',
      origin: 'GROUP',
      message: expect.objectContaining({ id: messageId }) as unknown,
    });
  });

  it('CA4: golpe e assédio entram em Críticos, e spam em Spam, na fila da moderação', async () => {
    const scam = await report('reporter', { reason: 'SCAM_OR_OFF_PLATFORM_PAYMENT' });
    const spam = await report('other', { reason: 'SPAM' });
    const idOf = (res: request.Response) => (res.body as { data: { id: string } }).data.id;

    const critical = await queuedIds('CRITICAL');
    const spamOnly = await queuedIds('SPAM');

    expect(critical).toContain(idOf(scam));
    expect(critical).not.toContain(idOf(spam));
    expect(spamOnly).toContain(idOf(spam));
    expect(spamOnly).not.toContain(idOf(scam));
  });
});

async function queuedIds(severity: 'CRITICAL' | 'SPAM', page = 1): Promise<string[]> {
  const res = await request(app)
    .get('/api/v1/admin/community/reports')
    .set(as('moderator'))
    .query({ severity, page, pageSize: QUEUE_PAGE_SIZE });
  const { data, meta } = res.body as { data: { id: string }[]; meta: { total: number } };
  const ids = data.map(({ id }) => id);
  if (data.length === 0 || page * QUEUE_PAGE_SIZE >= meta.total) return ids;
  return [...ids, ...(await queuedIds(severity, page + 1))];
}
