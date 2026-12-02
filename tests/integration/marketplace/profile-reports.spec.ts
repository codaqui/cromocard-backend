import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import { prisma } from '@/lib/prisma';

import { MarketplaceFixtures, type TestUser } from './marketplace-fixtures';

const app = createApp();
const marker = `denuncia-${crypto.randomUUID().slice(0, 8)}`;
const fixtures = new MarketplaceFixtures(marker);
let gabriel: TestUser;
let tiago: TestUser;
let vendedor: TestUser;
let admin: TestUser;
let excluido: TestUser;
let suspenso: TestUser;
let bloqueado: TestUser;
let alvoSimultaneo: TestUser;

beforeAll(async () => {
  await fixtures.setup();
  gabriel = await fixtures.createUser('gabriel');
  tiago = await fixtures.createUser('tiago');
  vendedor = await fixtures.createUser('vendedor', 'SELLER');
  admin = await fixtures.createUser('admin', 'ADMIN');
  excluido = await fixtures.createUser('excluido', 'CUSTOMER', { deletedAt: new Date() });
  suspenso = await fixtures.createUser('suspenso', 'CUSTOMER', { status: 'SUSPENDED' });
  bloqueado = await fixtures.createUser('bloqueado', 'CUSTOMER', { status: 'BLOCKED' });
  alvoSimultaneo = await fixtures.createUser('alvo-simultaneo');
});

afterAll(async () => {
  await prisma.report.deleteMany({ where: { reporterId: { in: [gabriel.id, vendedor.id] } } });
  await fixtures.cleanup();
});

const reportProfile = (target: string, body: object, user?: TestUser) => {
  const req = request(app).post(`/api/v1/profiles/${target}/reports`).send(body);
  return user ? req.set('Authorization', `Bearer ${user.token}`) : req;
};

const reportsAgainst = (targetUserId: string) =>
  prisma.report.findMany({ where: { targetUserId } });

describe('POST /api/v1/profiles/:userId/reports (PostgreSQL real)', () => {
  it('CA5: sem token responde 401', async () => {
    const res = await reportProfile(tiago.id, { reason: 'Tentativa de golpe' });
    expect(res.status).toBe(401);
  });

  it('L9: o administrador recebe 403', async () => {
    const res = await reportProfile(tiago.id, { reason: 'Tentativa de golpe' }, admin);
    expect(res.status).toBe(403);
  });

  it('CA2: sem motivo responde 400 e nada é gravado', async () => {
    const res = await reportProfile(tiago.id, { description: 'sem motivo' }, gabriel);
    expect(res.status).toBe(400);
    expect(await reportsAgainst(tiago.id)).toHaveLength(0);
  });

  it('CA3: detalhe com mais de 500 caracteres responde 400 e nada é gravado', async () => {
    const body = { reason: 'Outro motivo', description: 'a'.repeat(501) };
    const res = await reportProfile(tiago.id, body, gabriel);
    expect(res.status).toBe(400);
    expect(await reportsAgainst(tiago.id)).toHaveLength(0);
  });

  it('CA6: perfil de conta excluída responde 404', async () => {
    const res = await reportProfile(excluido.id, { reason: 'Perfil falso ou bot' }, gabriel);
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ error: 'PROFILE_NOT_FOUND' });
  });

  it('perfil de usuário suspenso ou bloqueado pode ser denunciado', async () => {
    const suspended = await reportProfile(suspenso.id, { reason: 'Perfil falso ou bot' }, gabriel);
    const blocked = await reportProfile(bloqueado.id, { reason: 'Perfil falso ou bot' }, gabriel);

    expect(suspended.status).toBe(201);
    expect(blocked.status).toBe(201);
  });

  it('L2: denunciar o próprio perfil responde 400', async () => {
    const res = await reportProfile(gabriel.id, { reason: 'Perfil falso ou bot' }, gabriel);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: 'CANNOT_REPORT_SELF' });
  });

  it('CA1: grava reports com PROFILE, o dono do perfil e PENDING', async () => {
    const body = { reason: 'Tentativa de golpe', description: 'Pediu Pix por fora.' };
    const res = await reportProfile(tiago.id, body, gabriel);

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ data: { status: 'PENDING' } });
    expect(await reportsAgainst(tiago.id)).toEqual([
      expect.objectContaining({
        reporterId: gabriel.id,
        targetUserId: tiago.id,
        targetType: 'PROFILE',
        reason: 'Tentativa de golpe',
        description: 'Pediu Pix por fora.',
        status: 'PENDING',
      }),
    ]);
  });

  it('L3: nova denúncia com outra ainda PENDING responde 409', async () => {
    const res = await reportProfile(tiago.id, { reason: 'Outro motivo' }, gabriel);
    expect(res.status).toBe(409);
    expect(await reportsAgainst(tiago.id)).toHaveLength(1);
  });

  it('R11: duas denúncias iguais ao mesmo tempo gravam uma só e a outra responde 409', async () => {
    const body = { reason: 'Perfil falso ou bot' };
    const responses = await Promise.all([
      reportProfile(alvoSimultaneo.id, body, gabriel),
      reportProfile(alvoSimultaneo.id, body, gabriel),
    ]);

    expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(await reportsAgainst(alvoSimultaneo.id)).toHaveLength(1);
  });

  it('L9: o vendedor também denuncia', async () => {
    const res = await reportProfile(tiago.id, { reason: 'Conteúdo ofensivo no perfil' }, vendedor);
    expect(res.status).toBe(201);
  });
});
