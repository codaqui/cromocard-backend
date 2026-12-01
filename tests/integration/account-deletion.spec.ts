import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import type { UserRole } from '@/generated/prisma/enums';
import { signAccessToken } from '@/lib/jwt';
import { hashPassword } from '@/lib/password';
import { prisma } from '@/lib/prisma';

const app = createApp();
const PASSWORD = 'Senha@Forte1';
const createdUserIds: string[] = [];
let passwordHash: string;

beforeAll(async () => {
  passwordHash = await hashPassword(PASSWORD);
});

afterAll(async () => {
  const ids = { in: createdUserIds };
  await prisma.auditLog.deleteMany({ where: { adminId: ids } });
  await prisma.refreshToken.deleteMany({ where: { userId: ids } });
  await prisma.user.deleteMany({ where: { id: ids } });
});

async function createUser(role: UserRole = 'CUSTOMER') {
  const user = await prisma.user.create({
    data: {
      name: 'Exclusão Integração',
      email: `ccd052-${crypto.randomUUID()}@cromocard.dev`,
      role,
      emailVerified: true,
      passwordHash,
    },
  });
  createdUserIds.push(user.id);
  return user;
}

function bearer(user: { id: string; role: UserRole }): string {
  return `Bearer ${signAccessToken({ id: user.id, role: user.role })}`;
}

function refreshCookie(res: request.Response): string {
  const cookies = (res.headers['set-cookie'] ?? []) as unknown as string[];
  return cookies.find((cookie) => cookie.startsWith('cromocard_refresh=')) ?? '';
}

function deleteMe(user: { id: string; role: UserRole }, body: object) {
  return request(app).delete('/api/v1/users/me').set('Authorization', bearer(user)).send(body);
}

describe('DELETE /api/v1/users/me (CCD052)', () => {
  it('CA7: responde 401 sem login', async () => {
    const res = await request(app).delete('/api/v1/users/me').send({ password: PASSWORD });

    expect(res.status).toBe(401);
  });

  it('L6: o administrador não exclui a própria conta', async () => {
    const admin = await createUser('ADMIN');

    const res = await deleteMe(admin, { password: PASSWORD });

    expect(res.status).toBe(403);
  });

  it('CA3: sem confirmação responde 400 e com senha errada 422, e a conta segue ativa', async () => {
    const user = await createUser();

    expect((await deleteMe(user, {})).body).toMatchObject({ error: 'CONFIRMATION_REQUIRED' });
    const wrong = await deleteMe(user, { password: 'Senha@Errada1' });

    expect(wrong.status).toBe(422);
    const stored = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(stored.deletedAt).toBeNull();
  });

  it('CA1, CA8 e L8: exclui, revoga o refresh anterior e grava a auditoria', async () => {
    const user = await createUser();
    const session = await request(app)
      .post('/api/v1/auth/login')
      .send({ login: user.email, password: PASSWORD, rememberMe: false });

    const res = await deleteMe(user, { password: PASSWORD });

    expect(res.status).toBe(204);
    const stored = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(stored.deletedAt).toBeInstanceOf(Date);
    const audit = await prisma.auditLog.findFirst({
      where: { adminId: user.id, action: 'USER_SELF_DELETED' },
    });
    expect(audit?.entityId).toBe(user.id);
    const refresh = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', refreshCookie(session));
    expect(refresh.status).toBe(401);
  });

  it('CA6: o login mostra ACCOUNT_DELETED e o restore reativa e já entra', async () => {
    const user = await createUser();
    await deleteMe(user, { password: PASSWORD });
    const credentials = { login: user.email, password: PASSWORD, rememberMe: false };

    const loginRes = await request(app).post('/api/v1/auth/login').send(credentials);
    const restoreRes = await request(app).post('/api/v1/auth/restore').send(credentials);

    expect(loginRes.body).toMatchObject({ error: 'ACCOUNT_DELETED' });
    expect(restoreRes.status).toBe(200);
    expect(refreshCookie(restoreRes)).not.toBe('');
    const stored = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(stored.deletedAt).toBeNull();
  });

  it('R10: o restore de conta ativa responde 409 ACCOUNT_NOT_DELETED', async () => {
    const user = await createUser();

    const res = await request(app)
      .post('/api/v1/auth/restore')
      .send({ login: user.email, password: PASSWORD, rememberMe: false });

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: 'ACCOUNT_NOT_DELETED' });
  });
});
