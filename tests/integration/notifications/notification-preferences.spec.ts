import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import { NOTIFICATION_EVENTS } from '@/domains/notifications/notification-types';
import type { UserRole } from '@/generated/prisma/client';
import { signAccessToken, verifyAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

const app = createApp();
const BASE = '/api/v1/me/notification-preferences';
const createdUserIds: string[] = [];

interface PreferencesBody {
  data: {
    channels: { inApp: boolean; email: boolean };
    events: { event: string; inApp: boolean; email: boolean }[];
  };
}

let token: string;

async function tokenFor(role: UserRole) {
  const user = await prisma.user.create({
    data: { name: role, email: `${role}-${crypto.randomUUID()}@cromocard.dev`, role },
  });
  createdUserIds.push(user.id);
  return signAccessToken({ id: user.id, role });
}

const allOn = () => ({
  channels: { inApp: true, email: true },
  events: NOTIFICATION_EVENTS.map((event) => ({ event, inApp: true, email: true })),
});

const call = (method: 'get' | 'patch' | 'delete', auth = token) =>
  request(app)[method](BASE).set('Authorization', `Bearer ${auth}`);

beforeAll(async () => {
  token = await tokenFor('CUSTOMER');
});

afterAll(async () => {
  await prisma.notificationPreference.deleteMany({ where: { userId: { in: createdUserIds } } });
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
});

describe('/me/notification-preferences', () => {
  it('sem escolha gravada, devolve tudo ligado', async () => {
    const res = await call('get');

    expect(res.status).toBe(200);
    expect((res.body as PreferencesBody).data).toEqual(allOn());
  });

  it('CA8: grava o e-mail desligado de um evento e continua desligado ao reabrir', async () => {
    const choice = allOn();
    choice.events = choice.events.map((item) =>
      item.event === 'GROUP_INVITES' ? { ...item, email: false } : item,
    );

    const saved = await call('patch').send(choice);
    const reopened = (await call('get')).body as PreferencesBody;

    expect(saved.status).toBe(200);
    expect(reopened.data.events.find(({ event }) => event === 'GROUP_INVITES')).toEqual({
      event: 'GROUP_INVITES',
      inApp: true,
      email: false,
    });
  });

  it('CA8: restaurar os padrões responde 204 e volta tudo a ligado', async () => {
    await call('patch').send({ ...allOn(), channels: { inApp: false, email: true } });

    const restored = await call('delete');

    expect(restored.status).toBe(204);
    expect(restored.body).toEqual({});
    expect((await call('get')).body).toEqual({ data: allOn() });
  });

  it('depois de restaurar, salvar de novo reativa as linhas excluídas, sem esbarrar no índice único (ADR-074, item 2)', async () => {
    const { id: userId } = verifyAccessToken(token);
    await call('patch').send(allOn());
    await call('delete');
    const rows = await prisma.notificationPreference.count({ where: { userId } });

    const resaved = await call('patch').send({
      ...allOn(),
      channels: { inApp: false, email: true },
    });

    expect(resaved.status).toBe(200);
    expect(((await call('get')).body as PreferencesBody).data.channels).toEqual({
      inApp: false,
      email: true,
    });
    expect(await prisma.notificationPreference.count({ where: { userId } })).toBe(rows);
    expect(await prisma.notificationPreference.count({ where: { userId, deletedAt: null } })).toBe(
      rows,
    );
  });

  it('recusa evento faltando ou repetido com 400', async () => {
    const missing = { ...allOn(), events: allOn().events.slice(1) };
    const repeated = { ...allOn(), events: [...allOn().events.slice(1), allOn().events[1]] };

    await expect(call('patch').send(missing)).resolves.toMatchObject({ status: 400 });
    await expect(call('patch').send(repeated)).resolves.toMatchObject({ status: 400 });
  });

  it('sem token responde 401 e o administrador responde 403', async () => {
    const admin = await tokenFor('ADMIN');

    await expect(request(app).get(BASE)).resolves.toMatchObject({ status: 401 });
    await expect(call('get', admin)).resolves.toMatchObject({ status: 403 });
  });
});
