import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';

import { MarketplaceFixtures, type TestUser } from './marketplace-fixtures';

const app = createApp();
const marker = `vend${crypto.randomUUID().slice(0, 6)}`;
const fixtures = new MarketplaceFixtures(marker);
const sellers = {} as Record<
  'trocas' | 'paused' | 'noStock' | 'suspended' | 'blocked' | 'deleted' | 'empty',
  TestUser
>;
const listings = {} as Record<'active' | 'paused', string>;

interface SellerBody {
  username: string;
  location: { city: string; state: string } | null;
  activeListingsCount: number;
}

interface PageBody<T> {
  data: T[];
  meta: { total: number };
}

const searchSellers = (q: string) => request(app).get('/api/v1/sellers').query({ q });

async function sellerNames(q = marker) {
  const res = await searchSellers(q);
  expect(res.status).toBe(200);
  return (res.body as PageBody<SellerBody>).data.map(({ username }) => username);
}

async function listingsOf(sellerId: string) {
  const res = await request(app).get('/api/v1/listings').query({ sellerId });
  expect(res.status).toBe(200);
  return res.body as PageBody<{ id: string }>;
}

beforeAll(async () => {
  await fixtures.setup();
  sellers.trocas = await fixtures.createUser('trocas', 'SELLER');
  sellers.paused = await fixtures.createUser('pausado', 'SELLER');
  sellers.noStock = await fixtures.createUser('esgotado', 'SELLER');
  sellers.suspended = await fixtures.createUser('suspenso', 'SELLER', { status: 'SUSPENDED' });
  sellers.blocked = await fixtures.createUser('bloqueado', 'SELLER', { status: 'BLOCKED' });
  sellers.deleted = await fixtures.createUser('excluido', 'SELLER', { deletedAt: new Date() });
  sellers.empty = await fixtures.createUser('vazio', 'SELLER');
  await fixtures.createUser('cliente', 'CUSTOMER');
  await fixtures.createAddress(sellers.trocas, { zipCode: '01310-100' });
  listings.active = await fixtures.createListing(sellers.trocas, { availableQuantity: 2 });
  listings.paused = await fixtures.createListing(sellers.trocas, { status: 'PAUSED' });
  await fixtures.createListing(sellers.paused, { status: 'PAUSED' });
  await fixtures.createListing(sellers.noStock, { availableQuantity: 0 });
  await fixtures.createListing(sellers.suspended);
  await fixtures.createListing(sellers.blocked);
  await fixtures.createListing(sellers.deleted);
});

afterAll(() => fixtures.cleanup());

describe('GET /api/v1/sellers', () => {
  it('CA1, CA12: sem login, acha o vendedor pelo trecho do nome, com a cidade e os anúncios ativos', async () => {
    const res = await searchSellers(`${marker}_TRO`);

    expect(res.status).toBe(200);
    expect((res.body as PageBody<SellerBody>).data).toEqual([
      expect.objectContaining({
        username: `${marker}_trocas`,
        location: { city: 'São Paulo', state: 'SP' },
        activeListingsCount: 1,
      }),
    ]);
  });

  it('CA4: cliente com o mesmo trecho no nome não aparece', async () => {
    expect(await sellerNames()).not.toContain(`${marker}_cliente`);
  });

  it('CA11, CA13: só aparece o vendedor ativo com anúncio ativo com estoque', async () => {
    expect(await sellerNames()).toEqual([`${marker}_trocas`]);
  });

  it('R3: o sublinhado do nome de usuário é literal, não um coringa', async () => {
    expect(await sellerNames(`${marker}_tro`)).toEqual([`${marker}_trocas`]);
    expect(await sellerNames(`${marker}_t_ocas`)).toEqual([]);
  });

  it('CA2: sem vendedor com o termo, a lista vem vazia', async () => {
    const res = await searchSellers(`${marker}zzz`);

    expect((res.body as PageBody<SellerBody>).data).toEqual([]);
  });

  it('R3: termo com menos de 2 caracteres responde 400', async () => {
    const res = await searchSellers('t');

    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe('VALIDATION_ERROR');
  });
});

describe('GET /api/v1/listings?sellerId', () => {
  it('CA1: devolve só o anúncio ativo do vendedor escolhido', async () => {
    const body = await listingsOf(sellers.trocas.id);

    expect(body.data.map(({ id }) => id)).toEqual([listings.active]);
  });

  it('CA3: vendedor sem anúncio ativo devolve a lista vazia', async () => {
    expect(await listingsOf(sellers.paused.id)).toMatchObject({ data: [], meta: { total: 0 } });
  });

  it('R4: sellerId que não é uuid responde 400', async () => {
    const res = await request(app).get('/api/v1/listings').query({ sellerId: 'abc' });

    expect(res.status).toBe(400);
  });
});
