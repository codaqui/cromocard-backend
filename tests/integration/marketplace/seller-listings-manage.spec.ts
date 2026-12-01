import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import { LISTINGS_PAGE_SIZE_MAX } from '@/domains/marketplace/listings/listings.validator';
import type { Prisma } from '@/generated/prisma/client';
import type { OrderStatus } from '@/generated/prisma/enums';
import { prisma } from '@/lib/prisma';
import { createStorageProvider } from '@/providers/storage/storage.factory';

import { MarketplaceFixtures, type TestUser } from './marketplace-fixtures';

const fixtures = new MarketplaceFixtures(`manage-${crypto.randomUUID().slice(0, 8)}`);
const app = createApp();
const users = {} as Record<'seller' | 'other' | 'restricted' | 'customer' | 'buyer', TestUser>;
const conditions = { mint: '' };
let buyerAddress = '';

type ListingData = Partial<Prisma.ListingUncheckedCreateInput>;

interface ApiBody {
  error?: string;
  message?: string;
  data: { id: string; status: string; price: string; updatedAt?: string; photos?: unknown[] };
}

const bodyOf = (res: request.Response) => res.body as ApiBody;

const as = (user: TestUser | null, req: request.Test) =>
  user ? req.set('Authorization', `Bearer ${user.token}`) : req;

const listingPath = (id: string, action = '') => `/api/v1/me/listings/${id}${action}`;

const pause = (id: string, user: TestUser | null = users.seller) =>
  as(user, request(app).post(listingPath(id, '/pause')));
const reactivate = (id: string, user: TestUser | null = users.seller) =>
  as(user, request(app).post(listingPath(id, '/reactivate')));
const remove = (id: string, user: TestUser | null = users.seller) =>
  as(user, request(app).delete(listingPath(id)));
const edit = (id: string, body: object, user: TestUser | null = users.seller) =>
  as(user, request(app).patch(listingPath(id)).send(body));
const detail = (id: string, user: TestUser | null = users.seller) =>
  as(user, request(app).get(listingPath(id)));

const publicIds = async () => {
  const res = await request(app)
    .get(`/api/v1/cards/${fixtures.card}/listings`)
    .query({ pageSize: LISTINGS_PAGE_SIZE_MAX });
  return (res.body as { data: { id: string }[] }).data.map(({ id }) => id);
};

const listingOf = (id: string) => prisma.listing.findUniqueOrThrow({ where: { id } });

function createListing(data: ListingData = {}, seller: TestUser = users.seller) {
  return fixtures.createListing(seller, { availableQuantity: 2, ...data });
}

async function createOrder(listingId: string, status: OrderStatus, itemsAmount = '1750.00') {
  return prisma.order.create({
    data: {
      listingId,
      buyerId: users.buyer.id,
      sellerId: users.seller.id,
      shippingAddressId: buyerAddress,
      itemsAmount,
      shippingAmount: '38.40',
      totalAmount: '1788.40',
      shippingMethod: 'Correios SEDEX',
      status,
    },
  });
}

beforeAll(async () => {
  await fixtures.setup();
  const ready = { stripeAccountStatus: 'READY' } as const;
  users.seller = await fixtures.createUser('vendedor', 'SELLER', ready);
  users.other = await fixtures.createUser('outro', 'SELLER', ready);
  users.restricted = await fixtures.createUser('restrito', 'SELLER', {
    stripeAccountStatus: 'VERIFYING',
  });
  users.customer = await fixtures.createUser('cliente');
  users.buyer = await fixtures.createUser('comprador');
  buyerAddress = await fixtures.createAddress(users.buyer);
  conditions.mint = (await prisma.cardCondition.findUniqueOrThrow({ where: { name: 'Mint' } })).id;
});

afterAll(async () => {
  const sellerIds = Object.values(users).map(({ id }) => id);
  await prisma.listingPhoto.deleteMany({ where: { listing: { sellerId: { in: sellerIds } } } });
  await fixtures.cleanup();
});

describe('acesso às ações do anúncio (R1)', () => {
  it('CA11: sem login responde 401, cliente 403 e outro vendedor 404 em todas as ações', async () => {
    const id = await createListing();

    for (const call of [detail, pause, reactivate, remove]) {
      expect((await call(id, null)).status).toBe(401);
      expect((await call(id, users.customer)).status).toBe(403);
      expect((await call(id, users.other)).body).toMatchObject({ error: 'LISTING_NOT_FOUND' });
    }
    expect((await edit(id, { price: '10.00' }, users.other)).status).toBe(400);
  });

  it('CA11: outro vendedor não edita um anúncio que não é dele', async () => {
    const id = await createListing();
    const body = { conditionId: conditions.mint, price: '10.00', availableQuantity: 1 };

    const res = await edit(id, body, users.other);

    expect(res.status).toBe(404);
    expect((await listingOf(id)).price.toFixed(2)).toBe('1750.00');
  });
});

describe('GET e PATCH /api/v1/me/listings/:id', () => {
  it('R3: o detalhe traz descrição, taxa, líquido, fotos e a última edição', async () => {
    const id = await createListing({ price: '1850.00', description: 'Carta perfeita' });

    const res = await detail(id);

    expect(res.status).toBe(200);
    expect(bodyOf(res).data).toMatchObject({
      id,
      price: '1850.00',
      platformFee: '92.50',
      netAmount: '1757.50',
      description: 'Carta perfeita',
      photos: [],
    });
    expect(bodyOf(res).data.updatedAt).toEqual(expect.any(String));
  });

  it('CA2: muda o preço, devolve taxa e líquido, e o marketplace mostra o preço novo', async () => {
    const id = await createListing({ price: '1850.00' });
    const body = { conditionId: conditions.mint, price: '1790.00', availableQuantity: 2 };

    const res = await edit(id, body);

    expect(res.status).toBe(200);
    expect(bodyOf(res).data).toMatchObject({
      price: '1790.00',
      platformFee: '89.50',
      netAmount: '1700.50',
      condition: { name: 'Mint' },
    });
    const listing = await request(app).get(`/api/v1/listings/${id}`);
    expect(bodyOf(listing).data.price).toBe('1790.00');
  });

  it('CA22: o pedido aguardando pagamento mantém o valor da compra depois da edição', async () => {
    const id = await createListing();
    const order = await createOrder(id, 'AWAITING_PAYMENT');
    const body = { conditionId: conditions.mint, price: '1500.00', availableQuantity: 2 };

    await edit(id, body);

    const saved = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(saved.itemsAmount.toFixed(2)).toBe('1750.00');
  });

  it('R4: apagar a descrição no editar grava a descrição vazia', async () => {
    const id = await createListing({ description: 'Carta perfeita' });
    const body = { conditionId: conditions.mint, price: '1750.00', availableQuantity: 2 };

    const res = await edit(id, { ...body, description: '' });

    expect(res.status).toBe(200);
    expect((await listingOf(id)).description).toBeNull();
  });

  it('CA3: preço zero, campo vazio e quantidade fora de 1 a 99 respondem 400 e nada muda', async () => {
    const id = await createListing();
    const base = { conditionId: conditions.mint, price: '100.00', availableQuantity: 1 };

    for (const body of [
      { ...base, price: '0' },
      { ...base, price: '' },
      { ...base, availableQuantity: 100 },
      { price: '100.00', availableQuantity: 1 },
    ]) {
      const res = await edit(id, body);
      expect(res.status).toBe(400);
      expect(bodyOf(res).error).toBe('VALIDATION_ERROR');
    }
    expect((await listingOf(id)).price.toFixed(2)).toBe('1750.00');
  });

  it('CA21: troca a foto do verso, mantém a frontal e grava deleted_at na substituída', async () => {
    const id = await createListing();
    const kept = 'https://cdn/listings/seed-listing-front.png';
    const added = createStorageProvider().getUrl(`listings/${users.seller.id}/verso-novo.png`);
    await prisma.listingPhoto.createMany({
      data: [
        { listingId: id, url: kept, sortOrder: 0 },
        { listingId: id, url: 'https://cdn/listings/seed-listing-back.png', sortOrder: 1 },
      ],
    });
    const body = {
      conditionId: conditions.mint,
      price: '1750.00',
      availableQuantity: 2,
      photoUrls: [kept, added],
    };

    const res = await edit(id, body);

    expect(bodyOf(res).data.photos).toEqual([
      { url: kept, sortOrder: 0 },
      { url: added, sortOrder: 1 },
    ]);
    const photos = await prisma.listingPhoto.findMany({ where: { listingId: id } });
    expect(photos.filter(({ deletedAt }) => deletedAt)).toHaveLength(1);
  });

  it('R18: recusa foto de outro vendedor com 400', async () => {
    const id = await createListing();
    const body = {
      conditionId: conditions.mint,
      price: '1750.00',
      availableQuantity: 2,
      photoUrls: ['https://outro.site/foto.png'],
    };

    expect((await edit(id, body)).status).toBe(400);
  });

  it('CA20: repor o estoque do esgotado leva o anúncio de volta à aba Ativos', async () => {
    const id = await createListing({ availableQuantity: 0 });
    const body = { conditionId: conditions.mint, price: '1750.00', availableQuantity: 3 };

    await edit(id, body);

    const active = await as(
      users.seller,
      request(app).get('/api/v1/me/listings').query({ status: 'ACTIVE' }),
    );
    const activeIds = (active.body as { data: { id: string }[] }).data.map(
      ({ id: listingId }) => listingId,
    );
    expect(activeIds).toContain(id);
  });
});

describe('DELETE /api/v1/me/listings/:id', () => {
  it('CA4: exclui o anúncio pausado, grava deleted_at e ele some do painel e do marketplace', async () => {
    const id = await createListing({ status: 'PAUSED' });

    const res = await remove(id);

    expect(res.status).toBe(204);
    expect((await listingOf(id)).deletedAt).not.toBeNull();
    expect((await detail(id)).status).toBe(404);
    expect(await publicIds()).not.toContain(id);
  });

  it('CA19: pedido pago ainda não entregue bloqueia a exclusão com 422', async () => {
    const id = await createListing();
    await createOrder(id, 'PAID');

    const res = await remove(id);

    expect(res.status).toBe(422);
    expect(bodyOf(res).error).toBe('LISTING_HAS_OPEN_ORDERS');
    expect((await listingOf(id)).deletedAt).toBeNull();
  });
});

describe('POST /api/v1/me/listings/:id/pause', () => {
  it('CA6: pausa o anúncio e ele some na hora da listagem pública', async () => {
    const id = await createListing();
    expect(await publicIds()).toContain(id);

    const res = await pause(id);

    expect(res.status).toBe(200);
    expect(bodyOf(res).data.status).toBe('PAUSED');
    expect(await publicIds()).not.toContain(id);
  });

  it('CA7: pedido aguardando pagamento bloqueia a pausa com 422', async () => {
    const id = await createListing();
    await createOrder(id, 'AWAITING_PAYMENT');

    const res = await pause(id);

    expect(res.status).toBe(422);
    expect(bodyOf(res).error).toBe('LISTING_HAS_PENDING_ORDER');
    expect((await listingOf(id)).status).toBe('ACTIVE');
  });

  it('CA10: pausar um anúncio pausado responde 422 INVALID_LISTING_STATUS', async () => {
    const id = await createListing({ status: 'PAUSED' });

    const res = await pause(id);

    expect(res.status).toBe(422);
    expect(bodyOf(res).error).toBe('INVALID_LISTING_STATUS');
  });
});

describe('POST /api/v1/me/listings/:id/reactivate', () => {
  it('CA8: reativa o anúncio pausado e ele volta à listagem pública', async () => {
    const id = await createListing({ status: 'PAUSED' });

    const res = await reactivate(id);

    expect(res.status).toBe(200);
    expect(bodyOf(res).data).toMatchObject({ status: 'ACTIVE', soldOut: false });
    expect(await publicIds()).toContain(id);
  });

  it('CA23: reativar sem estoque deixa o anúncio esgotado', async () => {
    const id = await createListing({ status: 'PAUSED', availableQuantity: 0 });

    const res = await reactivate(id);

    expect(bodyOf(res).data).toMatchObject({ status: 'ACTIVE', soldOut: true });
  });

  it('CA9: conta Stripe fora de READY recusa com 422 e o anúncio continua pausado', async () => {
    const id = await createListing({ status: 'PAUSED' }, users.restricted);

    const res = await reactivate(id, users.restricted);

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({
      error: 'STRIPE_ACCOUNT_NOT_READY',
      message: 'Não foi possível reativar: sua conta está com restrição',
    });
    expect((await listingOf(id)).status).toBe('PAUSED');
  });

  it('CA10: reativar um anúncio ativo responde 422 INVALID_LISTING_STATUS', async () => {
    const id = await createListing();

    const res = await reactivate(id);

    expect(res.status).toBe(422);
    expect(bodyOf(res).error).toBe('INVALID_LISTING_STATUS');
  });
});
