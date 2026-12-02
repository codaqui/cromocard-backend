import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import { buildOpenApiDocument } from '@/config/swagger';
import { adminOrdersModule } from '@/domains/admin/orders/admin-orders.module';
import { signAccessToken } from '@/lib/jwt';

const ORDER_ID = '0193a000-0000-7000-8000-000000000042';
const BASE = '/api/v1/admin/orders';

const routes = [
  ['get', `${BASE}/summary`],
  ['get', BASE],
  ['get', `${BASE}/${ORDER_ID}`],
  ['post', `${BASE}/${ORDER_ID}/cancel`],
  ['post', `${BASE}/${ORDER_ID}/release`],
] as const;

const tokenOf = (role: 'ADMIN' | 'CUSTOMER' | 'SELLER') =>
  signAccessToken({ id: crypto.randomUUID(), role });

const call = (method: 'get' | 'post', path: string, role?: 'ADMIN' | 'CUSTOMER' | 'SELLER') => {
  const pending = request(createApp())[method](path);
  return role ? pending.set('Authorization', `Bearer ${tokenOf(role)}`) : pending;
};

describe.each(routes)('rota de pedidos do admin %s %s (CCD111, R1)', (method, path) => {
  it('CA10: sem token responde 401', async () => {
    const res = await call(method, path);

    expect(res.status).toBe(401);
  });

  it.each(['CUSTOMER', 'SELLER'] as const)('CA10: %s recebe 403', async (role) => {
    const res = await call(method, path, role);

    expect(res.status).toBe(403);
  });
});

describe('validação das rotas de pedidos do admin (CCD111)', () => {
  it.each([
    ['aba desconhecida', `${BASE}?tab=ENVIADO`],
    ['período fora da lista', `${BASE}?period=15`],
    ['página com mais de 100', `${BASE}?pageSize=101`],
    ['id fora do formato UUID', `${BASE}/pedido-1`],
  ])('responde 400 VALIDATION_ERROR para %s', async (_case, path) => {
    const res = await call('get', path, 'ADMIN');

    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe('VALIDATION_ERROR');
  });

  it.each([
    ['vazio', ''],
    ['com 2 caracteres', 'ab'],
    ['com 256 caracteres', 'a'.repeat(256)],
  ])('CA5: o cancelamento com o motivo %s responde 400 no campo reason', async (_case, reason) => {
    const res = await call('post', `${BASE}/${ORDER_ID}/cancel`, 'ADMIN').send({ reason });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      error: 'VALIDATION_ERROR',
      details: [expect.objectContaining({ field: 'reason' })],
    });
  });

  it('CA5: o cancelamento sem corpo responde 400 no campo reason', async () => {
    const res = await call('post', `${BASE}/${ORDER_ID}/cancel`, 'ADMIN');

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ details: [expect.objectContaining({ field: 'reason' })] });
  });

  it('as ações recusam o id fora do formato UUID com 400', async () => {
    const cancel = await call('post', `${BASE}/pedido-1/cancel`, 'ADMIN').send({
      reason: 'Motivo',
    });
    const release = await call('post', `${BASE}/pedido-1/release`, 'ADMIN');

    expect([cancel.status, release.status]).toEqual([400, 400]);
  });
});

describe('documentação das rotas de pedidos do admin (CCD111, T6)', () => {
  it('as 5 rotas aparecem no /docs com os erros do plano', () => {
    const { paths = {} } = buildOpenApiDocument([adminOrdersModule]);

    expect(Object.keys(paths)).toEqual([
      '/admin/orders/summary',
      '/admin/orders',
      '/admin/orders/{id}',
      '/admin/orders/{id}/cancel',
      '/admin/orders/{id}/release',
    ]);
    const cancel = JSON.stringify(paths['/admin/orders/{id}/cancel']?.post?.responses);
    const release = JSON.stringify(paths['/admin/orders/{id}/release']?.post?.responses);
    [
      'ORDER_ALREADY_CLOSED',
      'INVALID_ORDER_STATUS',
      'PAYMENT_CHARGE_MISSING',
      'SHIPPING_PROVIDER_ERROR',
      'PAYMENT_PROVIDER_ERROR',
    ].forEach((code) => expect(cancel).toContain(code));
    [
      'ORDER_ALREADY_CLOSED',
      'INVALID_ORDER_STATUS',
      'STRIPE_ACCOUNT_NOT_READY',
      'PAYMENT_CHARGE_MISSING',
      'PAYMENT_PROVIDER_ERROR',
    ].forEach((code) => expect(release).toContain(code));
    const tab = paths['/admin/orders']?.get?.parameters?.find(
      (param) => 'name' in param && param.name === 'tab',
    );
    expect(JSON.stringify(tab)).toContain('PROBLEM_REPORTED');
  });
});
