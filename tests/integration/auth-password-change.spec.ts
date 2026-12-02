import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import { hashOpaqueToken } from '@/lib/opaque-token';
import { hashPassword, verifyPassword } from '@/lib/password';
import { prisma } from '@/lib/prisma';

const app = createApp();
const CHANGE = '/api/v1/auth/password/change';
const STATUS = '/api/v1/auth/password';
const CURRENT = 'Senha@Atual1';
const NEW_PASSWORD = 'Senha@Nova12';
const createdUserIds: string[] = [];

interface Session {
  status: number;
  accessToken: string;
  cookie: string;
}

async function createUser() {
  const user = await prisma.user.create({
    data: {
      name: 'Gabriel Senha',
      email: `troca-senha-${crypto.randomUUID()}@cromocard.dev`,
      role: 'CUSTOMER',
      emailVerified: true,
      passwordHash: await hashPassword(CURRENT),
    },
  });
  createdUserIds.push(user.id);
  return user;
}

async function signIn(email: string, password = CURRENT): Promise<Session> {
  const res = await request(app).post('/api/v1/auth/login').send({ login: email, password });
  const body = res.body as { data?: { accessToken: string } };
  const cookie = res.get('set-cookie')?.[0]?.split(';')[0] ?? '';
  return { status: res.status, accessToken: body.data?.accessToken ?? '', cookie };
}

function change(session: Session, body: object) {
  return request(app)
    .post(CHANGE)
    .set('Authorization', `Bearer ${session.accessToken}`)
    .set('Cookie', session.cookie)
    .send(body);
}

function refreshTokenOf({ cookie }: Session) {
  const token = decodeURIComponent(cookie.split('=')[1] ?? '');
  return prisma.refreshToken.findFirstOrThrow({ where: { tokenHash: hashOpaqueToken(token) } });
}

async function passwordHashOf(id: string) {
  return (await prisma.user.findUniqueOrThrow({ where: { id } })).passwordHash ?? '';
}

const validChange = {
  currentPassword: CURRENT,
  newPassword: NEW_PASSWORD,
  confirmPassword: NEW_PASSWORD,
};

afterAll(async () => {
  await prisma.refreshToken.deleteMany({ where: { userId: { in: createdUserIds } } });
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
});

describe('POST /api/v1/auth/password/change', () => {
  it('CA3: troca o hash, mantém a sessão atual e revoga as outras (L6)', async () => {
    const user = await createUser();
    const other = await signIn(user.email);
    const session = await signIn(user.email);

    const res = await change(session, validChange);

    expect(res.status).toBe(204);
    const hash = await passwordHashOf(user.id);
    expect(hash).not.toContain(NEW_PASSWORD);
    await expect(verifyPassword(hash, NEW_PASSWORD)).resolves.toBe(true);
    expect((await refreshTokenOf(session)).revokedAt).toBeNull();
    expect((await refreshTokenOf(other)).revokedAt).toBeInstanceOf(Date);
  });

  it('CA3: o login seguinte só funciona com a senha nova', async () => {
    const user = await createUser();

    await change(await signIn(user.email), validChange);

    expect((await signIn(user.email)).status).toBe(401);
    expect((await signIn(user.email, NEW_PASSWORD)).status).toBe(200);
  });

  it('CA4: senha atual errada responde 422 e não muda a senha', async () => {
    const user = await createUser();
    const before = await passwordHashOf(user.id);

    const res = await change(await signIn(user.email), {
      ...validChange,
      currentPassword: 'Errada@1234',
    });

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ error: 'CURRENT_PASSWORD_INCORRECT' });
    expect(await passwordHashOf(user.id)).toBe(before);
  });

  it('CA5: "abc12345" ou confirmação diferente respondem 400', async () => {
    const user = await createUser();
    const session = await signIn(user.email);

    const weak = await change(session, {
      ...validChange,
      newPassword: 'abc12345',
      confirmPassword: 'abc12345',
    });
    const mismatch = await change(session, { ...validChange, confirmPassword: 'Outra@Senha1' });

    expect(weak.status).toBe(400);
    expect(mismatch.body).toMatchObject({ error: 'VALIDATION_ERROR' });
  });

  it('L10: nova senha igual à atual responde 422', async () => {
    const user = await createUser();
    const same = { currentPassword: CURRENT, newPassword: CURRENT, confirmPassword: CURRENT };

    const res = await change(await signIn(user.email), same);

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ error: 'NEW_PASSWORD_SAME_AS_CURRENT' });
  });

  it('CA7: sem login responde 401', async () => {
    expect((await request(app).post(CHANGE).send(validChange)).status).toBe(401);
    expect((await request(app).get(STATUS)).status).toBe(401);
  });
});

describe('GET /api/v1/auth/password', () => {
  it('diz que a conta com senha tem senha', async () => {
    const user = await createUser();
    const session = await signIn(user.email);

    const res = await request(app)
      .get(STATUS)
      .set('Authorization', `Bearer ${session.accessToken}`);

    expect(res.body).toEqual({ data: { hasPassword: true } });
  });
});
