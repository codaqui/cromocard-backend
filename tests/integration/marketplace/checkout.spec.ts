import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';

import { MarketplaceFixtures, type TestUser } from './marketplace-fixtures';

const app = createApp();
const fixtures = new MarketplaceFixtures(`checkout-${crypto.randomUUID().slice(0, 8)}`);
const ids = {} as Record<
  | 'listing'
  | 'paused'
  | 'soldOut'
  | 'homeless'
  | 'home'
  | 'farm'
  | 'otherHome'
  | 'deleted'
  | 'ofSuspendedSeller',
  string
>;
const users = {} as Record<
  'buyer' | 'seller' | 'sellerBuyer' | 'suspended' | 'withCpf' | 'admin',
  TestUser
>;

const get = (user: TestUser | null, listingId: string) => {
  const req = request(app).get(`/api/v1/listings/${listingId}/checkout`);
  return user ? req.set('Authorization', `Bearer ${user.token}`) : req;
};
const quote = (user: TestUser, listingId: string, addressId: string) =>
  request(app)
    .post(`/api/v1/listings/${listingId}/shipping-quotes`)
    .set('Authorization', `Bearer ${user.token}`)
    .send({ addressId });
const errorOf = (res: request.Response) => (res.body as { error: string }).error;

beforeAll(async () => {
  await fixtures.setup();
  Object.assign(users, {
    buyer: await fixtures.createUser('ana'),
    seller: await fixtures.createUser('tiago', 'SELLER'),
    sellerBuyer: await fixtures.createUser('igor', 'SELLER'),
    suspended: await fixtures.createUser('diego', 'CUSTOMER', { status: 'SUSPENDED' }),
    withCpf: await fixtures.createUser('elisa', 'CUSTOMER', { cpf: '12345678909' }),
    admin: await fixtures.createUser('admin', 'ADMIN'),
  });
  await fixtures.createAddress(users.seller, { zipCode: '04538-132' });
  const homelessSeller = await fixtures.createUser('semcasa', 'SELLER');
  const suspendedSeller = await fixtures.createUser('bloqueado', 'SELLER', { status: 'SUSPENDED' });
  await fixtures.createAddress(suspendedSeller, { zipCode: '04538-132' });
  Object.assign(ids, {
    home: await fixtures.createAddress(users.buyer, { zipCode: '01310-200' }),
    farm: await fixtures.createAddress(users.buyer, {
      zipCode: '69900-000',
      isPrimary: false,
      label: 'Sítio',
    }),
    otherHome: await fixtures.createAddress(users.withCpf),
    listing: await fixtures.createListing(users.seller),
    paused: await fixtures.createListing(users.seller, { status: 'PAUSED' }),
    soldOut: await fixtures.createListing(users.seller, { availableQuantity: 0 }),
    homeless: await fixtures.createListing(homelessSeller),
    deleted: await fixtures.createListing(users.seller, { deletedAt: new Date() }),
    ofSuspendedSeller: await fixtures.createListing(suspendedSeller),
  });
});

afterAll(() => fixtures.cleanup());

describe('GET /api/v1/listings/:id/checkout', () => {
  it('CA1: devolve o anúncio, os endereços com o principal escolhido e o CPF pendente', async () => {
    const res = await get(users.buyer, ids.listing);

    const data = (
      res.body as { data: { defaultAddressId: string; cpfRequired: boolean; addresses: unknown[] } }
    ).data;
    expect(res.status).toBe(200);
    expect(data).toMatchObject({ defaultAddressId: ids.home, cpfRequired: true });
    expect(data.addresses).toHaveLength(2);
  });

  it('CA5: com CPF no cadastro, não pede o CPF', async () => {
    const res = await get(users.withCpf, ids.listing);

    expect((res.body as { data: { cpfRequired: boolean } }).data.cpfRequired).toBe(false);
  });

  it('CA8: o próprio, o pausado e o esgotado respondem 422', async () => {
    const responses = await Promise.all([
      get(users.seller, ids.listing),
      get(users.buyer, ids.paused),
      get(users.buyer, ids.soldOut),
    ]);

    expect(responses.map(({ status }) => status)).toEqual([422, 422, 422]);
    expect(responses.map(errorOf)).toEqual([
      'OWN_LISTING',
      'LISTING_UNAVAILABLE',
      'LISTING_UNAVAILABLE',
    ]);
  });

  it('CA8: anúncio excluído ou de vendedor suspenso responde 404 no checkout e no pedido', async () => {
    const order = (listingId: string) =>
      request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${users.buyer.token}`)
        .send({ listingId, addressId: ids.home, shippingServiceId: '2', cpf: '529.982.247-25' });

    const responses = await Promise.all([
      get(users.buyer, ids.deleted),
      get(users.buyer, ids.ofSuspendedSeller),
      order(ids.deleted),
      order(ids.ofSuspendedSeller),
    ]);

    expect(responses.map((res) => [res.status, errorOf(res)])).toEqual(
      Array.from({ length: 4 }, () => [404, 'LISTING_NOT_FOUND']),
    );
  });

  it('CA13: sem token 401, conta suspensa 403 ACCOUNT_INACTIVE, administrador 403 e vendedor compra', async () => {
    const [anonymous, suspended, admin, seller] = await Promise.all([
      get(null, ids.listing),
      get(users.suspended, ids.listing),
      get(users.admin, ids.listing),
      get(users.sellerBuyer, ids.listing),
    ]);

    expect([anonymous.status, suspended.status, admin.status, seller.status]).toEqual([
      401, 403, 403, 200,
    ]);
    expect(errorOf(suspended)).toBe('ACCOUNT_INACTIVE');
  });
});

describe('POST /api/v1/listings/:id/shipping-quotes', () => {
  it('CA1: cota Correios e Jadlog com preço e prazo', async () => {
    const res = await quote(users.buyer, ids.listing, ids.home);

    const options = (
      res.body as { data: { carrier: string; price: string; deliveryDays: number }[] }
    ).data;
    expect(res.status).toBe(200);
    expect(options.map(({ carrier, price }) => `${carrier} ${price}`)).toEqual([
      'Jadlog 19.80',
      'Correios 22.90',
      'Correios 38.40',
    ]);
  });

  it('CA10: CEP sem frete responde 422 NO_SHIPPING_AVAILABLE', async () => {
    const res = await quote(users.buyer, ids.listing, ids.farm);

    expect([res.status, errorOf(res)]).toEqual([422, 'NO_SHIPPING_AVAILABLE']);
  });

  it('CA26: vendedor sem endereço principal responde 422 SELLER_WITHOUT_ADDRESS', async () => {
    const res = await quote(users.buyer, ids.homeless, ids.home);

    expect([res.status, errorOf(res)]).toEqual([422, 'SELLER_WITHOUT_ADDRESS']);
  });

  it('R26: o endereço de outra pessoa responde 404 ADDRESS_NOT_FOUND', async () => {
    const res = await quote(users.buyer, ids.listing, ids.otherHome);

    expect([res.status, errorOf(res)]).toEqual([404, 'ADDRESS_NOT_FOUND']);
  });
});
