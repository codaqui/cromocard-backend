import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import type { UserRole } from '@/generated/prisma/enums';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

const app = createApp();
const userIds: string[] = [];
let customerToken = '';
let adminToken = '';

async function tokenFor(role: UserRole): Promise<string> {
  const user = await prisma.user.create({
    data: {
      name: `CEP ${role}`,
      email: `cep-${crypto.randomUUID()}@cromocard.dev`,
      role,
      emailVerified: true,
    },
  });
  userIds.push(user.id);
  return signAccessToken({ id: user.id, role });
}

const lookup = (zipCode: string, token = customerToken) =>
  request(app).get(`/api/v1/zip-codes/${zipCode}`).set('Authorization', `Bearer ${token}`);

beforeAll(async () => {
  customerToken = await tokenFor('CUSTOMER');
  adminToken = await tokenFor('ADMIN');
});

afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
});

describe('GET /api/v1/zip-codes/:zipCode (CCD048)', () => {
  it('CA22: devolve logradouro, bairro, cidade e UF do CEP', async () => {
    const res = await lookup('01310-100');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: {
        zipCode: '01310-100',
        street: 'Avenida Paulista',
        neighborhood: 'Bela Vista',
        city: 'São Paulo',
        state: 'SP',
      },
    });
  });

  it('CA22: CEP inexistente responde 404 ZIP_CODE_NOT_FOUND', async () => {
    const res = await lookup('12345678');

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ error: 'ZIP_CODE_NOT_FOUND' });
  });

  it('CA22: serviço de CEP fora do ar responde 503 ZIP_CODE_UNAVAILABLE', async () => {
    const res = await lookup('99999-999');

    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ error: 'ZIP_CODE_UNAVAILABLE' });
  });

  it('CEP fora do formato responde 400', async () => {
    expect((await lookup('0131')).status).toBe(400);
  });

  it('CA12: sem token responde 401 e o ADMIN recebe 403', async () => {
    expect((await request(app).get('/api/v1/zip-codes/01310100')).status).toBe(401);
    expect((await lookup('01310100', adminToken)).status).toBe(403);
  });
});
