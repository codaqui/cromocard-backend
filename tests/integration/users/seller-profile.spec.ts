import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import type { UserRole } from '@/generated/prisma/enums';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

const app = createApp();
const marker = `loja-${crypto.randomUUID().slice(0, 8)}`;
const userIds: string[] = [];
const LOGO_URL = 'http://localhost:9000/avatars/seller/logo.png';

interface TestUser {
  id: string;
  token: string;
}

interface SellerProfileBody {
  data: {
    storeName: string;
    storeNameEditable: boolean;
    username: string | null;
    bio: string | null;
    avatarUrl: string | null;
  };
}

const uniqueCnpj = () => crypto.randomUUID().replace(/\D/g, '').slice(0, 14).padEnd(14, '1');

async function createUser(key: string, role: UserRole = 'SELLER'): Promise<TestUser> {
  const user = await prisma.user.create({
    data: {
      name: `${marker} ${key}`,
      email: `${marker}-${key}@cromocard.dev`,
      username: `${marker}_${key}`.slice(0, 30),
      role,
    },
  });
  userIds.push(user.id);
  return { id: user.id, token: signAccessToken({ id: user.id, role }) };
}

async function createVerifiedSeller(key: string): Promise<TestUser> {
  const seller = await createUser(key);
  await prisma.sellerVerification.create({
    data: {
      userId: seller.id,
      legalName: 'Loja Teste LTDA',
      tradeName: 'Loja Teste',
      cnpj: uniqueCnpj(),
      responsibleName: 'Responsável Teste',
      responsibleCpf: '52998224725',
    },
  });
  return seller;
}

const getProfile = (user: TestUser | null) => {
  const req = request(app).get('/api/v1/me/seller-profile');
  return user ? req.set('Authorization', `Bearer ${user.token}`) : req;
};

const patchProfile = (user: TestUser, body: object) =>
  request(app)
    .patch('/api/v1/me/seller-profile')
    .set('Authorization', `Bearer ${user.token}`)
    .send(body);

const users = {} as Record<'verified' | 'unverified' | 'customer' | 'admin', TestUser>;

beforeAll(async () => {
  users.verified = await createVerifiedSeller('verificado');
  users.unverified = await createUser('sem-credenciamento');
  users.customer = await createUser('cliente', 'CUSTOMER');
  users.admin = await createUser('admin', 'ADMIN');
});

afterAll(async () => {
  const where = { userId: { in: userIds } };
  await prisma.profile.deleteMany({ where });
  await prisma.sellerVerification.deleteMany({ where });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
});

describe('GET e PATCH /api/v1/me/seller-profile', () => {
  it('R2: devolve o nome da loja do credenciamento e o nome de usuário', async () => {
    const res = await getProfile(users.verified);

    expect(res.status).toBe(200);
    expect((res.body as SellerProfileBody).data).toEqual({
      storeName: 'Loja Teste',
      storeNameEditable: true,
      username: `${marker}_verificado`.slice(0, 30),
      bio: null,
      avatarUrl: null,
    });
  });

  it('CA1: grava nome da loja, bio e logo', async () => {
    const res = await patchProfile(users.verified, {
      storeName: '  Loja Nova  ',
      bio: 'Cartas graduadas com envio rápido.',
      avatarUrl: LOGO_URL,
    });

    expect(res.status).toBe(200);
    expect((res.body as SellerProfileBody).data).toMatchObject({
      storeName: 'Loja Nova',
      bio: 'Cartas graduadas com envio rápido.',
      avatarUrl: LOGO_URL,
    });
    const verification = await prisma.sellerVerification.findUnique({
      where: { userId: users.verified.id },
    });
    expect(verification?.tradeName).toBe('Loja Nova');
  });

  it('CA4: nome vazio ou acima de 160 e bio acima de 300 respondem 400 sem gravar', async () => {
    const empty = await patchProfile(users.verified, { storeName: '   ' });
    const long = await patchProfile(users.verified, { storeName: 'a'.repeat(161) });
    const bio = await patchProfile(users.verified, { bio: 'b'.repeat(301) });

    expect([empty.status, long.status, bio.status]).toEqual([400, 400, 400]);
    expect((await getProfile(users.verified)).body).toMatchObject({
      data: { storeName: 'Loja Nova' },
    });
  });

  it('sem credenciamento: nome do usuário só leitura, 422 no nome e bio editável', async () => {
    const before = (await getProfile(users.unverified)).body as SellerProfileBody;
    const name = await patchProfile(users.unverified, { storeName: 'Outra' });
    const bio = await patchProfile(users.unverified, { bio: 'Minha bio' });

    expect(before.data).toMatchObject({
      storeName: `${marker} sem-credenciamento`,
      storeNameEditable: false,
    });
    expect(name.status).toBe(422);
    expect((name.body as { error: string }).error).toBe('STORE_NAME_NOT_EDITABLE');
    expect((bio.body as SellerProfileBody).data.bio).toBe('Minha bio');
  });

  it('CA6: sem login responde 401; cliente e administrador, 403', async () => {
    expect((await getProfile(null)).status).toBe(401);
    expect((await getProfile(users.customer)).status).toBe(403);
    expect((await patchProfile(users.admin, { bio: 'x' })).status).toBe(403);
  });
});
