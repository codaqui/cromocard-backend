import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';

import { MarketplaceFixtures, type TestUser } from './marketplace-fixtures';

const app = createApp();
const fixtures = new MarketplaceFixtures(`detalhe-${crypto.randomUUID().slice(0, 8)}`);
const UNKNOWN_ID = '0199a000-0000-7000-8000-000000000099';
const ids = {} as Record<
  'active' | 'paused' | 'soldOut' | 'deleted' | 'suspended' | 'withoutAddress',
  string
>;
let seller: TestUser;

interface Detail {
  price: string;
  availability: string;
  availableQuantity: number;
  card: { name: string; number: string };
  condition: { name: string } | null;
  seller: { username: string; location: { city: string; state: string } | null };
}

const detailOf = async (id: string) => request(app).get(`/api/v1/listings/${id}`);
const dataOf = (res: request.Response) => (res.body as { data: Detail }).data;

beforeAll(async () => {
  await fixtures.setup();
  seller = await fixtures.createUser('tiago', 'SELLER');
  await fixtures.createAddress(seller);
  const suspended = await fixtures.createUser('suspenso', 'SELLER', { status: 'SUSPENDED' });
  const homeless = await fixtures.createUser('semcasa', 'SELLER');
  Object.assign(ids, {
    active: await fixtures.createListing(seller),
    paused: await fixtures.createListing(seller, { status: 'PAUSED' }),
    soldOut: await fixtures.createListing(seller, { availableQuantity: 0 }),
    deleted: await fixtures.createListing(seller, { deletedAt: new Date() }),
    suspended: await fixtures.createListing(suspended),
    withoutAddress: await fixtures.createListing(homeless),
  });
});

afterAll(() => fixtures.cleanup());

describe('GET /api/v1/listings/:id', () => {
  it('CA29: devolve o anúncio com a carta, a condição e a cidade do vendedor, sem login', async () => {
    const res = await detailOf(ids.active);

    expect(res.status).toBe(200);
    expect(dataOf(res)).toMatchObject({
      price: '1750.00',
      availability: 'AVAILABLE',
      availableQuantity: 1,
      card: { number: '10' },
      seller: { location: { city: 'São Paulo', state: 'SP' } },
    });
  });

  it('CA7: o pausado e o esgotado aparecem como indisponíveis', async () => {
    const [paused, soldOut] = await Promise.all([detailOf(ids.paused), detailOf(ids.soldOut)]);

    expect([paused.status, soldOut.status]).toEqual([200, 200]);
    expect([dataOf(paused).availability, dataOf(soldOut).availability]).toEqual([
      'UNAVAILABLE',
      'UNAVAILABLE',
    ]);
  });

  it('CA8: excluído, de vendedor suspenso ou inexistente responde 404 LISTING_NOT_FOUND', async () => {
    const responses = await Promise.all([ids.deleted, ids.suspended, UNKNOWN_ID].map(detailOf));

    expect(responses.map(({ status }) => status)).toEqual([404, 404, 404]);
    expect(responses.map(({ body }) => (body as { error: string }).error)).toEqual([
      'LISTING_NOT_FOUND',
      'LISTING_NOT_FOUND',
      'LISTING_NOT_FOUND',
    ]);
  });

  it('R25: vendedor sem endereço principal fica sem cidade', async () => {
    const res = await detailOf(ids.withoutAddress);

    expect(dataOf(res).seller.location).toBeNull();
  });

  it('R25: os outros anúncios da carta trazem a cidade do vendedor', async () => {
    const res = await request(app).get(
      `/api/v1/cards/${fixtures.card}/listings?excludeListingId=${ids.active}`,
    );

    const items = (res.body as { data: Detail[] }).data;
    expect(items.map(({ seller: { location } }) => location)).toEqual([null]);
  });
});
