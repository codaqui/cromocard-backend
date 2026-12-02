import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import type { Prisma } from '@/generated/prisma/client';
import { OrderStatus, PaymentStatus } from '@/generated/prisma/enums';
import { prisma } from '@/lib/prisma';

import { MarketplaceFixtures, type TestUser } from './marketplace-fixtures';

const app = createApp();
const fixtures = new MarketplaceFixtures(`meus-pedidos-${crypto.randomUUID().slice(0, 8)}`);
let seller: TestUser;
let ana: TestUser;
let bruno: TestUser;
let admin: TestUser;
let listingId: string;
let anaAddress: string;
let albumId: string;

type OrderData = Partial<Prisma.OrderUncheckedCreateInput> & { payment?: PaymentStatus };

const day = (date: number, hour = 12) => new Date(Date.UTC(2026, 10, date, hour));

async function createOrder(
  buyer: TestUser,
  { payment = PaymentStatus.APPROVED, ...data }: OrderData,
) {
  const order = await prisma.order.create({
    data: {
      listingId,
      buyerId: buyer.id,
      sellerId: seller.id,
      shippingAddressId: buyer === ana ? anaAddress : await fixtures.createAddress(buyer),
      itemsAmount: '1750.00',
      shippingAmount: '38.40',
      totalAmount: '1788.40',
      shippingMethod: 'Correios SEDEX',
      ...data,
    },
  });
  await prisma.payment.create({
    data: { orderId: order.id, method: 'CREDIT_CARD', value: '1788.40', status: payment },
  });
  return order;
}

const asUser = (user: TestUser, req: request.Test) =>
  req.set('Authorization', `Bearer ${user.token}`);
const list = (user: TestUser, query = '') =>
  asUser(user, request(app).get(`/api/v1/orders${query}`));
const detail = (user: TestUser, id: string) =>
  asUser(user, request(app).get(`/api/v1/orders/${id}`));
const dataOf = <T>(res: request.Response) => (res.body as { data: T }).data;

interface ListBody {
  data: { id: string; status: string; card: { name: string }; seller: { username: string } }[];
  meta: { total: number; totalPages: number; counts: Record<string, number> };
}

const ids = { delivered: '', shipped: '', paid: '', expired: '', completed: '', bruno: '' };

beforeAll(async () => {
  await fixtures.setup();
  const album = await prisma.album.create({ data: { title: 'Copa do Mundo 2026' } });
  albumId = album.id;
  await prisma.card.update({ where: { id: fixtures.card }, data: { albumId } });
  seller = await fixtures.createUser('tiago', 'SELLER');
  await fixtures.createAddress(seller, { zipCode: '04538-132' });
  ana = await fixtures.createUser('ana');
  bruno = await fixtures.createUser('bruno');
  admin = await fixtures.createUser('admin', 'ADMIN');
  anaAddress = await fixtures.createAddress(ana, { zipCode: '01310-200' });
  listingId = await fixtures.createListing(seller);
  ids.delivered = (
    await createOrder(ana, {
      status: OrderStatus.DELIVERED,
      createdAt: day(18),
      paidAt: day(18, 17),
      shippedAt: day(19),
      deliveredAt: day(20, 13),
      trackingCode: 'AA123456789BR',
      trackingUrl: 'https://rastreio/AA123456789BR',
    })
  ).id;
  ids.shipped = (await createOrder(ana, { status: OrderStatus.SHIPPED, createdAt: day(17) })).id;
  ids.paid = (await createOrder(ana, { status: OrderStatus.PAID, createdAt: day(15) })).id;
  ids.expired = (
    await createOrder(ana, {
      status: OrderStatus.CANCELED,
      createdAt: day(10),
      cancelReason: 'pagamento não concluído',
      payment: PaymentStatus.REJECTED,
    })
  ).id;
  ids.completed = (
    await createOrder(ana, {
      status: OrderStatus.COMPLETED,
      createdAt: day(9),
      releasedAt: day(16),
    })
  ).id;
  ids.bruno = (await createOrder(bruno, { status: OrderStatus.SHIPPED, createdAt: day(21) })).id;
});

afterAll(async () => {
  await fixtures.cleanup();
  await prisma.album.delete({ where: { id: albumId } });
});

describe('GET /api/v1/orders', () => {
  it('CA1: lista só os pedidos da Ana, do mais recente ao mais antigo, com carta, vendedor e as contagens', async () => {
    const res = await list(ana);

    const body = res.body as ListBody;
    expect(res.status).toBe(200);
    expect(body.data.map(({ id }) => id)).toEqual([
      ids.delivered,
      ids.shipped,
      ids.paid,
      ids.expired,
      ids.completed,
    ]);
    expect(body.data[0]).toMatchObject({
      status: 'DELIVERED',
      totalAmount: '1788.40',
      card: { name: expect.stringContaining('Lionel Messi') as string },
    });
    expect(body.meta).toMatchObject({ total: 5, totalPages: 1 });
    expect(body.meta.counts).toEqual({
      ALL: 5,
      AWAITING_PAYMENT: 0,
      PAID: 1,
      SHIPPED: 1,
      DELIVERED: 1,
      COMPLETED: 1,
      CANCELED: 1,
    });
  });

  it('CA2: a aba Enviado traz só o pedido enviado', async () => {
    const res = await list(ana, '?status=SHIPPED');

    const body = res.body as ListBody;
    expect(body.data.map(({ id }) => id)).toEqual([ids.shipped]);
    expect(body.meta.total).toBe(1);
  });

  it('CA12: pagina pelo pageSize e diz o total de páginas', async () => {
    const res = await list(ana, '?pageSize=2&page=3');

    const body = res.body as ListBody;
    expect(body.data.map(({ id }) => id)).toEqual([ids.completed]);
    expect(body.meta).toMatchObject({ total: 5, totalPages: 3 });
  });

  it('CA6: o cliente sem pedidos recebe a lista vazia', async () => {
    const res = await list(await fixtures.createUser('sem-pedidos'));

    expect(res.status).toBe(200);
    expect((res.body as ListBody).data).toEqual([]);
  });

  it('recusa status inexistente com 400', async () => {
    const res = await list(ana, '?status=PERDIDO');

    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe('VALIDATION_ERROR');
  });

  it('CA8: sem token responde 401', async () => {
    const res = await request(app).get('/api/v1/orders');

    expect(res.status).toBe(401);
  });

  it('R1: o vendedor lista as compras dele e o administrador recebe 403', async () => {
    const [asSeller, asAdmin] = await Promise.all([list(seller), list(admin)]);

    expect(asSeller.status).toBe(200);
    expect((asSeller.body as ListBody).data).toEqual([]);
    expect(asAdmin.status).toBe(403);
  });
});

describe('GET /api/v1/orders/:id', () => {
  it('CA3, CA4, CA16: o pedido entregue traz linha do tempo, rastreio, endereço, carta com coleção, vendedor com cidade, valores e a liberação', async () => {
    const res = await detail(ana, ids.delivered);

    expect(res.status).toBe(200);
    expect(dataOf(res)).toMatchObject({
      id: ids.delivered,
      listingId,
      shippingMethod: 'Correios SEDEX',
      trackingCode: 'AA123456789BR',
      trackingUrl: 'https://rastreio/AA123456789BR',
      itemsAmount: '1750.00',
      shippingAmount: '38.40',
      totalAmount: '1788.40',
      card: { number: '10', albumName: 'Copa do Mundo 2026' },
      seller: { city: 'São Paulo', state: 'SP' },
      shippingAddress: { zipCode: '01310-200', street: 'Avenida Paulista' },
      timeline: {
        paidAt: day(18, 17).toISOString(),
        shippedAt: day(19).toISOString(),
        deliveredAt: day(20, 13).toISOString(),
        releasedAt: null,
      },
      releaseAt: day(27, 13).toISOString(),
      canConfirmReceipt: true,
      canReportProblem: true,
      problemReportedAt: null,
      refunded: false,
    });
  });

  it('CCD110 CA15 e CA17: o enviado deixa relatar problema, e o relatado traz a data e suspende a liberação', async () => {
    const reported = await createOrder(ana, {
      status: OrderStatus.DELIVERED,
      deliveredAt: day(20, 13),
      problemDescription: 'Chegou dobrada.',
      problemReportedAt: day(21, 10),
    });

    const shipped = dataOf(await detail(ana, ids.shipped));
    const withProblem = dataOf(await detail(ana, reported.id));

    expect(shipped).toMatchObject({ canReportProblem: true, canConfirmReceipt: false });
    expect(withProblem).toMatchObject({
      problemReportedAt: day(21, 10).toISOString(),
      releaseAt: null,
      canConfirmReceipt: true,
      canReportProblem: false,
    });
    expect(withProblem).not.toHaveProperty('problemDescription');
  });

  it('CA7: cancelado por expiração traz o motivo e nenhum reembolso', async () => {
    const res = await detail(ana, ids.expired);

    expect(dataOf(res)).toMatchObject({
      status: 'CANCELED',
      cancelReason: 'pagamento não concluído',
      refunded: false,
      releaseAt: null,
      canConfirmReceipt: false,
    });
  });

  it('CA7: cancelado depois de pago e reembolsado traz o reembolso', async () => {
    const order = await createOrder(ana, {
      status: OrderStatus.CANCELED,
      cancelReason: 'Vendedor não enviou a carta no prazo.',
      payment: PaymentStatus.REFUNDED,
    });
    await prisma.payment.update({ where: { orderId: order.id }, data: { refundedAt: day(22) } });

    const res = await detail(ana, order.id);

    expect(dataOf(res)).toMatchObject({ refunded: true, refundedAt: day(22).toISOString() });
  });

  it('CA8: o pedido do Bruno responde 404 para a Ana', async () => {
    const res = await detail(ana, ids.bruno);

    expect(res.status).toBe(404);
    expect((res.body as { error: string }).error).toBe('ORDER_NOT_FOUND');
  });

  it('CA8: sem token responde 401', async () => {
    const res = await request(app).get(`/api/v1/orders/${ids.delivered}`);

    expect(res.status).toBe(401);
  });
});
