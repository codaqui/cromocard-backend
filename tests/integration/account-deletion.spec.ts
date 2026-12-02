import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import type { ListingStatus, OrderStatus, UserRole } from '@/generated/prisma/enums';
import { signAccessToken } from '@/lib/jwt';
import { hashPassword } from '@/lib/password';
import { prisma } from '@/lib/prisma';

const app = createApp();
const PASSWORD = 'Senha@Forte1';
const createdUserIds: string[] = [];
const MARKER = `ccd052-${crypto.randomUUID().slice(0, 8)}`;
let passwordHash: string;
let cardId: string;
let conditionId: string;

beforeAll(async () => {
  passwordHash = await hashPassword(PASSWORD);
  const card = await prisma.card.create({
    data: { name: `${MARKER} Carta`, number: '7', frontImageUrl: 'https://cdn/carta.png' },
  });
  const condition = await prisma.cardCondition.create({
    data: { name: `${MARKER}-boa`, sortOrder: 98 },
  });
  cardId = card.id;
  conditionId = condition.id;
});

afterAll(async () => {
  const ids = { in: createdUserIds };
  await prisma.order.deleteMany({ where: { OR: [{ buyerId: ids }, { sellerId: ids }] } });
  await prisma.address.deleteMany({ where: { userId: ids } });
  await prisma.listing.deleteMany({ where: { sellerId: ids } });
  await prisma.groupMember.deleteMany({ where: { userId: ids } });
  await prisma.group.deleteMany({ where: { creatorId: ids } });
  await prisma.auditLog.deleteMany({ where: { adminId: ids } });
  await prisma.refreshToken.deleteMany({ where: { userId: ids } });
  await prisma.user.deleteMany({ where: { id: ids } });
  await prisma.card.deleteMany({ where: { id: cardId } });
  await prisma.cardCondition.deleteMany({ where: { id: conditionId } });
});

interface OrderParties {
  seller: { id: string };
  buyer: { id: string };
  status: OrderStatus;
}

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

type TestUser = Awaited<ReturnType<typeof createUser>>;

async function createListing(seller: { id: string }, status: ListingStatus) {
  const listing = await prisma.listing.create({
    data: { cardId, conditionId, sellerId: seller.id, price: '50.00', status },
  });
  return listing.id;
}

async function createOrder({ seller, buyer, status }: OrderParties) {
  const address = await prisma.address.create({
    data: {
      userId: buyer.id,
      label: 'Casa',
      zipCode: '01310-100',
      street: 'Avenida Paulista',
      number: '1000',
      neighborhood: 'Bela Vista',
      city: 'São Paulo',
      state: 'SP',
      isPrimary: true,
    },
  });
  await prisma.order.create({
    data: {
      listingId: await createListing(seller, 'PAUSED'),
      buyerId: buyer.id,
      sellerId: seller.id,
      shippingAddressId: address.id,
      quantity: 1,
      itemsAmount: '50.00',
      totalAmount: '50.00',
      shippingMethod: 'PAC',
      status,
    },
  });
}

async function createGroup(name: string, admin: TestUser, members: TestUser[]) {
  await prisma.group.create({
    data: {
      name,
      creatorId: admin.id,
      accessType: 'OPEN',
      members: {
        create: [{ userId: admin.id, role: 'ADMIN' }, ...members.map(({ id }) => ({ userId: id }))],
      },
    },
  });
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

  it('CA3: o DELETE sem corpo responde 400 CONFIRMATION_REQUIRED', async () => {
    const user = await createUser();

    const res = await request(app).delete('/api/v1/users/me').set('Authorization', bearer(user));

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: 'CONFIRMATION_REQUIRED' });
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
    expect(await prisma.refreshToken.count({ where: { userId: user.id, revokedAt: null } })).toBe(
      0,
    );
  });

  it('CA8: depois do restore, o refresh de antes da exclusão continua recusado', async () => {
    const user = await createUser();
    const credentials = { login: user.email, password: PASSWORD, rememberMe: false };
    const before = await request(app).post('/api/v1/auth/login').send(credentials);
    await deleteMe(user, { password: PASSWORD });
    await request(app).post('/api/v1/auth/restore').send(credentials);

    const refresh = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', refreshCookie(before));

    expect(refresh.status).toBe(401);
  });

  it('L4, L9: pedido pago como comprador ou vendedor bloqueia com 422 ORDERS_IN_PROGRESS', async () => {
    const seller = await createUser('SELLER');
    const buyer = await createUser();
    await createOrder({ seller, buyer, status: 'PAID' });

    const asSeller = await deleteMe(seller, { password: PASSWORD });
    const asBuyer = await deleteMe(buyer, { password: PASSWORD });

    expect([asSeller.status, asBuyer.status]).toEqual([422, 422]);
    expect(asSeller.body).toMatchObject({ error: 'ORDERS_IN_PROGRESS' });
    const stillActive = await prisma.user.count({
      where: { id: { in: [seller.id, buyer.id] }, deletedAt: null },
    });
    expect(stillActive).toBe(2);
  });

  it('L4: a única admin de um grupo com outro membro recebe 422 SOLE_GROUP_ADMIN com o nome', async () => {
    const owner = await createUser();
    const member = await createUser();
    const name = `Grupo ${crypto.randomUUID().slice(0, 8)}`;
    await createGroup(name, owner, [member]);

    const res = await deleteMe(owner, { password: PASSWORD });

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ error: 'SOLE_GROUP_ADMIN' });
    expect(JSON.stringify(res.body)).toContain(name);
  });

  it('L10: a única admin de um grupo sem outros membros exclui a conta', async () => {
    const owner = await createUser();
    await createGroup(`Sozinha ${crypto.randomUUID().slice(0, 8)}`, owner, []);

    const res = await deleteMe(owner, { password: PASSWORD });

    expect(res.status).toBe(204);
  });

  it('CA5, L11: os anúncios ativos e pausados viram CLOSED e somem da listagem pública', async () => {
    const seller = await createUser('SELLER');
    const active = await createListing(seller, 'ACTIVE');
    const paused = await createListing(seller, 'PAUSED');

    const res = await deleteMe(seller, { password: PASSWORD });

    expect(res.status).toBe(204);
    const listings = await prisma.listing.findMany({
      where: { id: { in: [active, paused] } },
      select: { status: true },
    });
    expect(listings.map(({ status }) => status)).toEqual(['CLOSED', 'CLOSED']);
    const publicList = await request(app).get(`/api/v1/listings?sellerId=${seller.id}`);
    expect((publicList.body as { data: unknown[] }).data).toEqual([]);
    expect((await request(app).get(`/api/v1/listings/${active}`)).status).toBe(404);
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
