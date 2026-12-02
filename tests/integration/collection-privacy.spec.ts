import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import { collectionPrivacyService } from '@/domains/collection/collection.module';
import type { UserRole } from '@/generated/prisma/enums';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

const app = createApp();
const PRIVACY = '/api/v1/collections/me/privacy';
const createdUserIds: string[] = [];

async function createUser(role: UserRole = 'CUSTOMER') {
  const user = await prisma.user.create({
    data: {
      name: 'Gabriel Privacidade',
      email: `privacidade-${crypto.randomUUID()}@cromocard.dev`,
      role,
      emailVerified: true,
    },
  });
  createdUserIds.push(user.id);
  return { id: user.id, token: signAccessToken({ id: user.id, role }) };
}

let owner: Awaited<ReturnType<typeof createUser>>;

beforeAll(async () => {
  owner = await createUser();
});

afterAll(async () => {
  await prisma.collection.deleteMany({ where: { userId: { in: createdUserIds } } });
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
});

function patchPrivacy(token: string, body: object) {
  return request(app).patch(PRIVACY).set('Authorization', `Bearer ${token}`).send(body);
}

describe('/api/v1/collections/me/privacy', () => {
  it('sem coleção, a privacidade vem com o default do DER: privada', async () => {
    const res = await request(app).get(PRIVACY).set('Authorization', `Bearer ${owner.token}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { isPublic: false } });
  });

  it('CA1: ligar e desligar "Coleção pública" grava collections.is_public na hora', async () => {
    const on = await patchPrivacy(owner.token, { isPublic: true });
    expect(on.body).toEqual({ data: { isPublic: true } });

    const res = await patchPrivacy(owner.token, { isPublic: false });

    expect(res.status).toBe(200);
    const stored = await prisma.collection.findUniqueOrThrow({ where: { userId: owner.id } });
    expect(stored.isPublic).toBe(false);
  });

  it('CA2: a coleção privada não aparece para outra pessoa', async () => {
    const visitor = await createUser();
    await patchPrivacy(owner.token, { isPublic: false });

    const forVisitor = await collectionPrivacyService.isCollectionVisibleTo(owner.id, visitor.id);
    const forOwner = await collectionPrivacyService.isCollectionVisibleTo(owner.id, owner.id);

    expect(forVisitor).toBe(false);
    expect(forOwner).toBe(true);
  });

  it('VALIDATION_ERROR: isPublic precisa ser booleano', async () => {
    const res = await patchPrivacy(owner.token, { isPublic: 'sim' });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: 'VALIDATION_ERROR' });
  });

  it('CA7: sem login responde 401', async () => {
    expect((await request(app).get(PRIVACY)).status).toBe(401);
    expect((await request(app).patch(PRIVACY).send({ isPublic: true })).status).toBe(401);
  });

  it('L11: o administrador não usa a página', async () => {
    const admin = await createUser('ADMIN');

    expect((await patchPrivacy(admin.token, { isPublic: true })).status).toBe(403);
  });
});
