import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app';
import type { Prisma } from '@/generated/prisma/client';
import type { OrderStatus, PaymentStatus } from '@/generated/prisma/enums';
import { prisma } from '@/lib/prisma';
import { mailProvider } from '@/providers/mail/mail.factory';
import type { InMemoryMailProvider } from '@/providers/mail/memory.mail-provider';
import {
  FAKE_REJECTED_REFUND_CHARGE,
  type FakePaymentProvider,
} from '@/providers/payment/fake.payment-provider';
import { PaymentProviderError } from '@/providers/payment/payment.errors';
import { paymentProvider } from '@/providers/payment/payment-provider.instance';
import {
  FAKE_OFFLINE_LABEL_SUFFIX,
  FAKE_POSTED_LABEL_SUFFIX,
} from '@/providers/shipping/fake.shipping-provider';

import { MarketplaceFixtures, type TestUser } from './marketplace/marketplace-fixtures';

const fake = paymentProvider as FakePaymentProvider;
const sent = (mailProvider as InMemoryMailProvider).sent;
const MARKER = `ao${crypto.randomUUID().slice(0, 8)}`;
const LIST_MARKER = `${MARKER}lista`;
const fixtures = new MarketplaceFixtures(MARKER);
const HOUR_IN_MS = 60 * 60 * 1000;
const DAY_IN_MS = 24 * HOUR_IN_MS;
const BASE = '/api/v1/admin/orders';

type Buyer = TestUser & { addressId: string };
type Body<T> = { data: T };
type ErrorBody = { error: string; message: string };

interface Totals {
  amount: string;
  orders: number;
}

interface Summary {
  custody: Totals;
  toReleaseIn7Days: Totals;
  releasedThisMonth: Totals;
  pendingTransfers: { orders: number };
}

interface ListItem {
  id: string;
  code: number;
  status: OrderStatus;
  late: boolean;
  releasePending: boolean;
  problemReported: boolean;
  statusDetail: { kind: string; at?: string; days?: number; service?: string } | null;
  seller: { username: string | null };
}

interface ListBody {
  data: ListItem[];
  meta: {
    total: number;
    totalPages: number;
    page: number;
    pageSize: number;
    counts: Record<string, number> & { ALL: number; PROBLEM_REPORTED: number };
  };
}

const users = {} as Record<
  'admin' | 'customer' | 'seller' | 'readySeller' | 'listSeller' | 'otherListSeller',
  TestUser
>;
const buyers = {} as Record<'main' | 'list', Buyer>;
const listings = new Map<string, string>();
const extra = { category: '', album: '', card: '' };
let sequence = 0;

const PAYMENT_BY_STATUS: Record<OrderStatus, PaymentStatus> = {
  AWAITING_PAYMENT: 'PENDING',
  PAID: 'APPROVED',
  SHIPPED: 'APPROVED',
  DELIVERED: 'APPROVED',
  COMPLETED: 'APPROVED',
  CANCELED: 'REFUNDED',
};

const hoursAgo = (hours: number) => new Date(Date.now() - hours * HOUR_IN_MS);
const cents = (amount: string) => Math.round(Number(amount) * 100);
const app = () => createApp();

interface OrderSpec {
  status: OrderStatus;
  seller?: TestUser;
  buyer?: Buyer;
  listingId?: string;
  items?: string;
  shipping?: string;
  createdHoursAgo?: number;
  data?: Partial<Prisma.OrderUncheckedCreateInput>;
  payment?: Partial<Prisma.PaymentUncheckedCreateWithoutOrderInput>;
}

async function createOrder({
  status,
  seller = users.seller,
  buyer = buyers.main,
  listingId,
  items = '1750.00',
  shipping = '38.40',
  createdHoursAgo = 2,
  data = {},
  payment = {},
}: OrderSpec) {
  sequence += 1;
  const total = (Number(items) + Number(shipping)).toFixed(2);
  const awaiting = status === 'AWAITING_PAYMENT';
  const order = await prisma.order.create({
    data: {
      listingId: listingId ?? (listings.get(seller.id) as string),
      buyerId: buyer.id,
      sellerId: seller.id,
      shippingAddressId: buyer.addressId,
      itemsAmount: items,
      shippingAmount: shipping,
      totalAmount: total,
      shippingMethod: 'Correios SEDEX',
      status,
      createdAt: hoursAgo(createdHoursAgo),
      paidAt: awaiting ? null : hoursAgo(createdHoursAgo),
      ...data,
      payment: {
        create: {
          method: 'CREDIT_CARD',
          value: total,
          status: PAYMENT_BY_STATUS[status],
          chargeId: awaiting ? null : `ch_fake_${MARKER}_${sequence}`,
          ...payment,
        },
      },
    },
  });
  return order;
}

const delivered = (
  deliveredHoursAgo: number,
  data: Partial<Prisma.OrderUncheckedCreateInput> = {},
) => ({
  shippingLabelId: `fake-${MARKER}-${sequence + 1}`,
  shippedAt: hoursAgo(deliveredHoursAgo + 24),
  deliveredAt: hoursAgo(deliveredHoursAgo),
  trackingCode: 'AA123456789BR',
  trackingUrl: 'https://www.melhorrastreio.com.br/rastreio/AA123456789BR',
  ...data,
});

const completed = (releasedAt: Date, data: Partial<Prisma.OrderUncheckedCreateInput> = {}) => ({
  ...delivered(240),
  releasedAt,
  stripeTransferId: `tr_fake_${MARKER}_${sequence + 1}`,
  ...data,
});

function get(path: string, query: Record<string, string> = {}, token = users.admin.token) {
  return request(app()).get(`${BASE}${path}`).query(query).set('Authorization', `Bearer ${token}`);
}

function post(path: string, body?: object) {
  const pending = request(app())
    .post(`${BASE}${path}`)
    .set('Authorization', `Bearer ${users.admin.token}`);
  return body ? pending.send(body) : pending;
}

const cancel = (orderId: string, reason = 'Carta chegou com a borda dobrada') =>
  post(`/${orderId}/cancel`, { reason });
const release = (orderId: string) => post(`/${orderId}/release`);
const summaryNow = async () => ((await get('/summary')).body as Body<Summary>).data;
const listOf = async (query: Record<string, string>) => (await get('', query)).body as ListBody;
const codeQuery = (code: number) => `#PED-${String(code).padStart(5, '0')}`;
const stockOf = async (listingId: string) =>
  (await prisma.listing.findUniqueOrThrow({ where: { id: listingId } })).availableQuantity;
const auditOf = (orderId: string) =>
  prisma.auditLog.findMany({ where: { entityId: orderId }, orderBy: { createdAt: 'asc' } });
const storedOf = (orderId: string) =>
  prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { payment: true } });
const mailsTo = (...emails: string[]) => sent.filter(({ to }) => emails.includes(to));

async function createBuyer(
  key: string,
  data: Partial<Prisma.UserCreateInput> = {},
): Promise<Buyer> {
  const user = await fixtures.createUser(key, 'CUSTOMER', data);
  return { ...user, addressId: await fixtures.createAddress(user) };
}

async function createSeller(key: string, data: Partial<Prisma.UserCreateInput>) {
  const seller = await fixtures.createUser(key, 'SELLER', data);
  listings.set(seller.id, await fixtures.createListing(seller, { availableQuantity: 5 }));
  return seller;
}

const verifying = (key: string) =>
  ({ stripeAccountId: `acct_fake_${MARKER}_${key}`, stripeAccountStatus: 'VERIFYING' }) as const;
const ready = (id: string) => ({ stripeAccountId: id, stripeAccountStatus: 'READY' }) as const;

beforeAll(async () => {
  await fixtures.setup();
  users.admin = await fixtures.createUser('admin', 'ADMIN');
  users.customer = await fixtures.createUser('cliente', 'CUSTOMER');
  users.seller = await createSeller('vendedor', verifying('vendedor'));
  users.readySeller = await createSeller('pronto', ready(`acct_fake_${MARKER}_pronto`));
  users.listSeller = await createSeller('listavb', verifying('listavb'));
  users.otherListSeller = await createSeller('listavc', verifying('listavc'));
  buyers.main = await createBuyer('comprador');
  buyers.list = await createBuyer('listac', {
    name: `Carla ${LIST_MARKER} Souza`,
    username: null,
  });
  const category = await prisma.category.create({ data: { name: `${MARKER} Pokémon TCG` } });
  const album = await prisma.album.create({
    data: { title: `${MARKER} Destinos Brilhantes`, categoryId: category.id },
  });
  const card = await prisma.card.create({
    data: { name: `${MARKER} Charizard VMAX Shiny`, albumId: album.id },
  });
  Object.assign(extra, { category: category.id, album: album.id, card: card.id });
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await prisma.auditLog.deleteMany({ where: { adminId: users.admin.id } });
  await fixtures.cleanup();
  const created = (id: string) => ({ id: { in: [id].filter(Boolean) } });
  await prisma.card.deleteMany({ where: created(extra.card) });
  await prisma.album.deleteMany({ where: created(extra.album) });
  await prisma.category.deleteMany({ where: created(extra.category) });
});

describe('GET /api/v1/admin/orders/summary (CCD111, R3)', () => {
  it('CA1 e CA22: soma custódia, a liberar em 7 dias, liberado no mês e repasses pendentes pela regra da L1', async () => {
    const before = await summaryNow();
    await createOrder({ status: 'PAID', items: '100.00', shipping: '10.00' });
    await createOrder({
      status: 'SHIPPED',
      items: '200.00',
      shipping: '10.00',
      data: delivered(0, { deliveredAt: null }),
    });
    await createOrder({
      status: 'DELIVERED',
      items: '300.00',
      shipping: '10.00',
      data: delivered(24),
    });
    await createOrder({
      status: 'DELIVERED',
      items: '400.00',
      shipping: '10.00',
      data: delivered(240, { releaseFailedAt: hoursAgo(1) }),
    });
    await createOrder({
      status: 'DELIVERED',
      items: '500.00',
      shipping: '10.00',
      data: delivered(24, {
        releaseFailedAt: hoursAgo(1),
        problemDescription: 'Borda dobrada',
        problemReportedAt: hoursAgo(2),
      }),
    });
    await createOrder({
      status: 'COMPLETED',
      items: '600.00',
      shipping: '10.00',
      data: completed(new Date(Date.now() - 60_000), { platformFee: '25.00' }),
    });
    await createOrder({
      status: 'COMPLETED',
      items: '200.00',
      shipping: '10.00',
      data: completed(new Date(Date.now() - 120_000)),
    });
    await createOrder({ status: 'COMPLETED', items: '700.00', data: completed(hoursAgo(40 * 24)) });
    await createOrder({
      status: 'CANCELED',
      items: '800.00',
      payment: { refundedAt: hoursAgo(1) },
    });
    await createOrder({ status: 'AWAITING_PAYMENT', items: '900.00' });
    await createOrder({
      status: 'DELIVERED',
      items: '1000.00',
      data: delivered(24, { deletedAt: new Date() }),
    });

    const after = await summaryNow();

    expect(cents(after.custody.amount) - cents(before.custody.amount)).toBe(155_000);
    expect(after.custody.orders - before.custody.orders).toBe(5);
    expect(cents(after.toReleaseIn7Days.amount) - cents(before.toReleaseIn7Days.amount)).toBe(
      66_500,
    );
    expect(after.toReleaseIn7Days.orders - before.toReleaseIn7Days.orders).toBe(2);
    expect(cents(after.releasedThisMonth.amount) - cents(before.releasedThisMonth.amount)).toBe(
      76_500,
    );
    expect(after.releasedThisMonth.orders - before.releasedThisMonth.orders).toBe(2);
    expect(after.pendingTransfers.orders - before.pendingTransfers.orders).toBe(1);
  });

  it('CA20: os totais não seguem os filtros da lista', async () => {
    const plain = await summaryNow();
    const filtered = await get('/summary', { period: 'all', tab: 'PAID', q: MARKER });

    expect((filtered.body as Body<Summary>).data).toEqual(plain);
  });
});

describe('GET /api/v1/admin/orders (CCD111, R4–R6, R13, R15–R17)', () => {
  const codes = {} as Record<string, number>;
  const ids = {} as Record<string, string>;

  beforeAll(async () => {
    const make = async (key: string, spec: OrderSpec) => {
      const order = await createOrder({ seller: users.listSeller, buyer: buyers.list, ...spec });
      codes[key] = order.code;
      ids[key] = order.id;
    };
    await make('old', {
      status: 'COMPLETED',
      createdHoursAgo: 40 * 24,
      data: completed(hoursAgo(39 * 24)),
    });
    await make('canceled', {
      status: 'CANCELED',
      createdHoursAgo: 90,
      payment: { refundedAt: hoursAgo(80) },
    });
    await make('late', { status: 'PAID', createdHoursAgo: 74 });
    await make('completed', {
      status: 'COMPLETED',
      createdHoursAgo: 70,
      data: completed(hoursAgo(2)),
    });
    await make('problem', {
      status: 'DELIVERED',
      createdHoursAgo: 60,
      data: delivered(20, { problemDescription: 'Borda dobrada', problemReportedAt: hoursAgo(5) }),
    });
    await make('failed', {
      status: 'DELIVERED',
      createdHoursAgo: 50,
      data: delivered(240, { releaseFailedAt: hoursAgo(1) }),
    });
    await make('delivered', { status: 'DELIVERED', createdHoursAgo: 40, data: delivered(20) });
    await make('shipped', {
      status: 'SHIPPED',
      createdHoursAgo: 30,
      data: { ...delivered(0, { deliveredAt: null }), shippingMethod: 'Correios PAC' },
    });
    await make('paid', { status: 'PAID', seller: users.otherListSeller, createdHoursAgo: 5 });
    await make('awaiting', { status: 'AWAITING_PAYMENT', createdHoursAgo: 1 });
  });

  it('CA1: lista os criados nos últimos 30 dias, do mais recente ao mais antigo, 8 por página, com as contagens', async () => {
    const { data, meta } = await listOf({ q: LIST_MARKER });

    expect(data.map(({ code }) => code)).toEqual(
      ['awaiting', 'paid', 'shipped', 'delivered', 'failed', 'problem', 'completed', 'late'].map(
        (key) => codes[key],
      ),
    );
    expect(meta).toMatchObject({ page: 1, pageSize: 8, total: 9, totalPages: 2 });
    expect(meta.counts).toEqual({
      ALL: 9,
      AWAITING_PAYMENT: 1,
      PAID: 2,
      SHIPPED: 1,
      DELIVERED: 3,
      COMPLETED: 1,
      CANCELED: 1,
      PROBLEM_REPORTED: 1,
    });
    const page2 = await listOf({ q: LIST_MARKER, page: '2' });
    expect(page2.data.map(({ code }) => code)).toEqual([codes.canceled]);
  });

  it('CA1: o pago há 3 dias sem etiqueta tem o selo Atrasado e "Sem etiqueta há 3 dias"', async () => {
    const { data } = await listOf({ q: LIST_MARKER, tab: 'PAID' });

    expect(data.find(({ id }) => id === ids.late)).toMatchObject({
      late: true,
      statusDetail: { kind: 'NO_LABEL_FOR', days: 3 },
    });
  });

  it('CA21: cada status mostra a sua linha de apoio, e o repasse falhado o selo Repasse pendente', async () => {
    const { data } = await listOf({ q: LIST_MARKER, period: 'all', pageSize: '20' });
    const detailOf = (key: string) => data.find(({ id }) => id === ids[key]);

    expect(detailOf('awaiting')?.statusDetail?.kind).toBe('RESERVED_UNTIL');
    expect(detailOf('paid')?.statusDetail?.kind).toBe('SHIP_BY');
    expect(detailOf('shipped')?.statusDetail).toEqual({
      kind: 'SHIPPED_VIA',
      service: 'Correios PAC',
    });
    expect(detailOf('delivered')?.statusDetail?.kind).toBe('RELEASES_ON');
    expect(detailOf('failed')).toMatchObject({
      releasePending: true,
      statusDetail: { kind: 'TRANSFER_FAILED' },
    });
    expect(detailOf('completed')?.statusDetail?.kind).toBe('RELEASED_ON');
    expect(detailOf('canceled')?.statusDetail).toEqual({ kind: 'REFUNDED' });
  });

  it('CA2: a aba Entregue mostra só os entregues', async () => {
    const { data, meta } = await listOf({ q: LIST_MARKER, tab: 'DELIVERED' });

    expect(data.map(({ id }) => id).sort()).toEqual(
      [ids.delivered, ids.failed, ids.problem].sort(),
    );
    expect(data.every(({ status }) => status === 'DELIVERED')).toBe(true);
    expect(meta.total).toBe(3);
  });

  it('CA2: a busca pelo nome de usuário do vendedor, sem diferenciar maiúsculas, mostra só os pedidos dele', async () => {
    const username = `${MARKER}_listavc`;

    const { data } = await listOf({ q: username.toUpperCase() });

    expect(data.map(({ id }) => id)).toEqual([ids.paid]);
    expect(data[0]?.seller.username).toBe(username);
  });

  it('CA2: a busca pelo nome do comprador em minúsculas mostra os pedidos dele', async () => {
    const { meta } = await listOf({ q: `carla ${LIST_MARKER} souza` });

    expect(meta.counts.ALL).toBe(9);
  });

  it('CA2: a busca pelo número com "#PED-" ou "PED-" mostra só o pedido, e o número puro inclui o pedido', async () => {
    const withHash = await listOf({ q: codeQuery(codes.delivered as number) });
    const withoutHash = await listOf({ q: codeQuery(codes.delivered as number).slice(1) });
    const bare = await listOf({ q: String(codes.delivered), pageSize: '100', period: 'all' });

    expect(withHash.data.map(({ id }) => id)).toEqual([ids.delivered]);
    expect(withoutHash.data.map(({ id }) => id)).toEqual([ids.delivered]);
    expect(bare.data.map(({ id }) => id)).toContain(ids.delivered);
  });

  it('CA9: "PED-99999" não acha pedido nenhum', async () => {
    const { data, meta } = await listOf({ q: 'PED-99999' });

    expect(data).toEqual([]);
    expect(meta).toMatchObject({ total: 0, counts: { ALL: 0 } });
  });

  it('CA20: o pedido de 40 dias fica fora de 30 e de 7 dias e entra em 90 dias e em "Todos", e as abas aumentam', async () => {
    const in30 = await listOf({ q: LIST_MARKER, tab: 'COMPLETED' });
    const in7 = await listOf({ q: LIST_MARKER, tab: 'COMPLETED', period: '7' });
    const in90 = await listOf({ q: LIST_MARKER, tab: 'COMPLETED', period: '90' });
    const all = await listOf({ q: LIST_MARKER, tab: 'COMPLETED', period: 'all' });

    expect(in30.data.map(({ id }) => id)).toEqual([ids.completed]);
    expect(in7.data.map(({ id }) => id)).toEqual([ids.completed]);
    expect(in90.data.map(({ id }) => id)).toEqual([ids.completed, ids.old]);
    expect(all.meta.total).toBe(2);
    expect(in90.meta.counts.ALL).toBe(in30.meta.counts.ALL + 1);
  });

  it('CA22: a aba Problema relatado mostra só o pedido com o relato, com o selo', async () => {
    const { data, meta } = await listOf({ q: LIST_MARKER, tab: 'PROBLEM_REPORTED' });

    expect(data.map(({ id }) => id)).toEqual([ids.problem]);
    expect(data[0]).toMatchObject({ problemReported: true, releasePending: false });
    expect(meta.counts.PROBLEM_REPORTED).toBe(1);
  });

  it('CA1: sem busca, a lista traz os pedidos de todos, do mais recente ao mais antigo', async () => {
    const newest = await createOrder({
      status: 'AWAITING_PAYMENT',
      data: { createdAt: new Date(Date.now() + 60_000) },
    });

    const { data, meta } = await listOf({});

    expect(data[0]?.id).toBe(newest.id);
    expect(meta.pageSize).toBe(8);
    expect(meta.total).toBe(meta.counts.ALL);
    expect(meta.counts.AWAITING_PAYMENT).toBeGreaterThanOrEqual(1);
  });

  it('recusa a aba desconhecida com 400', async () => {
    const res = await get('', { tab: 'ENVIADO' });

    expect(res.status).toBe(400);
  });
});

describe('GET /api/v1/admin/orders/:id (CCD111, R7, R18)', () => {
  it('CA3: mostra a linha do tempo, o pagamento com a taxa e o líquido, o envio, a carta e a conta Stripe pronta', async () => {
    const listingId = await fixtures.createListing(users.readySeller, { cardId: extra.card });
    const order = await createOrder({
      status: 'DELIVERED',
      seller: users.readySeller,
      listingId,
      data: delivered(20),
    });

    const res = await get(`/${order.id}`);

    expect(res.status).toBe(200);
    const { data } = res.body as Body<Record<string, unknown>>;
    expect(data).toMatchObject({
      id: order.id,
      code: order.code,
      status: 'DELIVERED',
      card: {
        name: `${MARKER} Charizard VMAX Shiny`,
        category: `${MARKER} Pokémon TCG`,
        album: `${MARKER} Destinos Brilhantes`,
        condition: `${MARKER}-bom`,
      },
      seller: { id: users.readySeller.id, username: `${MARKER}_pronto`, stripeAccountReady: true },
      buyer: { id: buyers.main.id, username: `${MARKER}_comprador` },
      releaseDays: 7,
      payment: {
        itemsAmount: '1750.00',
        shippingAmount: '38.40',
        shippingMethod: 'Correios SEDEX',
        totalAmount: '1788.40',
        platformFee: '87.50',
        sellerNetAmount: '1662.50',
        chargeId: `ch_fake_${MARKER}_${sequence}`,
        transferId: null,
      },
      shipping: { method: 'Correios SEDEX', trackingCode: 'AA123456789BR' },
      actions: { canCancel: true, canRelease: true },
      problem: null,
    });
    const timeline = data.timeline as Record<string, string>;
    expect(new Date(timeline.releaseAt as string).getTime()).toBe(
      (order.deliveredAt as Date).getTime() + 7 * DAY_IN_MS,
    );
    expect(timeline.paidAt).not.toBeNull();
    expect(data.seller).not.toHaveProperty('email');
  });

  it('CA7: o pago só oferece "Cancelar e reembolsar"', async () => {
    const order = await createOrder({ status: 'PAID' });

    const { data } = (await get(`/${order.id}`)).body as Body<{ actions: object }>;

    expect(data.actions).toEqual({ canCancel: true, canRelease: false });
  });

  it('responde 404 ORDER_NOT_FOUND ao pedido inexistente', async () => {
    const res = await get(`/${crypto.randomUUID()}`);

    expect(res.status).toBe(404);
    expect((res.body as ErrorBody).error).toBe('ORDER_NOT_FOUND');
  });
});

describe('POST /api/v1/admin/orders/:id/cancel (CCD111, R8–R10, R19, R20, R22)', () => {
  it('CA4: reembolsa o total pela cobrança, grava cancelado e reembolsado, registra a auditoria e avisa as duas partes', async () => {
    const order = await createOrder({ status: 'DELIVERED', data: delivered(20) });
    const listingId = order.listingId;
    const stockBefore = await stockOf(listingId);

    const res = await cancel(order.id);

    expect(res.status).toBe(200);
    expect((res.body as Body<Record<string, unknown>>).data).toMatchObject({
      status: 'CANCELED',
      cancelReason: 'Carta chegou com a borda dobrada',
      statusDetail: { kind: 'REFUNDED' },
      actions: { canCancel: false, canRelease: false },
    });
    const refund = fake.refundOf(order.id);
    expect(refund).toMatchObject({
      amountInCents: 178840,
      chargeId: `ch_fake_${MARKER}_${sequence}`,
    });
    const stored = await storedOf(order.id);
    expect(stored).toMatchObject({
      status: 'CANCELED',
      cancelReason: 'Carta chegou com a borda dobrada',
    });
    expect(stored.payment).toMatchObject({ status: 'REFUNDED' });
    expect(stored.payment?.refundedAt).toBeInstanceOf(Date);
    const [audit] = await auditOf(order.id);
    expect(audit).toMatchObject({
      adminId: users.admin.id,
      action: 'ORDER_REFUNDED',
      entityType: 'ORDER',
    });
    expect(audit?.details).toMatchObject({
      reason: 'Carta chegou com a borda dobrada',
      refundId: refund?.id,
      amount: '1788.40',
      restocked: false,
    });
    await vi.waitFor(() =>
      expect(mailsTo(fixtures.emailOf('comprador'), fixtures.emailOf('vendedor'))).toHaveLength(2),
    );
    expect(await stockOf(listingId)).toBe(stockBefore);
  });

  it('CA24: o pedido pago devolve a unidade ao estoque', async () => {
    const listingId = await fixtures.createListing(users.seller, { availableQuantity: 0 });
    const order = await createOrder({ status: 'PAID', listingId });

    expect((await cancel(order.id)).status).toBe(200);

    expect(await stockOf(listingId)).toBe(1);
  });

  it('CA23: o enviado com a etiqueta cancelável tem a etiqueta cancelada e devolve a unidade', async () => {
    const listingId = await fixtures.createListing(users.seller, { availableQuantity: 0 });
    const order = await createOrder({
      status: 'SHIPPED',
      listingId,
      data: delivered(0, { deliveredAt: null }),
    });

    expect((await cancel(order.id)).status).toBe(200);

    expect(await stockOf(listingId)).toBe(1);
    expect((await auditOf(order.id))[0]?.details).toMatchObject({
      labelCanceled: true,
      restocked: true,
    });
  });

  it('CA23: o enviado já postado só reembolsa, sem devolver a unidade', async () => {
    const listingId = await fixtures.createListing(users.seller, { availableQuantity: 0 });
    const order = await createOrder({
      status: 'SHIPPED',
      listingId,
      data: delivered(0, {
        deliveredAt: null,
        shippingLabelId: `fake-${MARKER}${FAKE_POSTED_LABEL_SUFFIX}`,
      }),
    });

    expect((await cancel(order.id)).status).toBe(200);

    expect(fake.refundOf(order.id)).toBeDefined();
    expect((await storedOf(order.id)).status).toBe('CANCELED');
    expect(await stockOf(listingId)).toBe(0);
  });

  it('CA23: com o Melhor Envio fora do ar, responde 502 e nada muda', async () => {
    const listingId = await fixtures.createListing(users.seller, { availableQuantity: 0 });
    const order = await createOrder({
      status: 'SHIPPED',
      listingId,
      data: delivered(0, {
        deliveredAt: null,
        shippingLabelId: `fake-${MARKER}${FAKE_OFFLINE_LABEL_SUFFIX}`,
      }),
    });

    const res = await cancel(order.id);

    expect(res.status).toBe(502);
    expect((res.body as ErrorBody).error).toBe('SHIPPING_PROVIDER_ERROR');
    expect(fake.refundOf(order.id)).toBeUndefined();
    expect((await storedOf(order.id)).status).toBe('SHIPPED');
    expect(await stockOf(listingId)).toBe(0);
  });

  it('CA11: com a Stripe recusando o reembolso, responde 502 e o pedido, o estoque e a auditoria não mudam', async () => {
    const listingId = await fixtures.createListing(users.seller, { availableQuantity: 0 });
    const order = await createOrder({
      status: 'PAID',
      listingId,
      payment: { chargeId: FAKE_REJECTED_REFUND_CHARGE },
    });

    const res = await cancel(order.id);

    expect(res.status).toBe(502);
    expect((res.body as ErrorBody).error).toBe('PAYMENT_PROVIDER_ERROR');
    const stored = await storedOf(order.id);
    expect(stored).toMatchObject({ status: 'PAID', cancelReason: null });
    expect(stored.payment).toMatchObject({ status: 'APPROVED', refundedAt: null });
    expect(await stockOf(listingId)).toBe(0);
    expect(await auditOf(order.id)).toEqual([]);
  });

  it.each([
    ['COMPLETED', 'ORDER_ALREADY_CLOSED'],
    ['CANCELED', 'ORDER_ALREADY_CLOSED'],
    ['AWAITING_PAYMENT', 'INVALID_ORDER_STATUS'],
  ] as const)('CA8: o pedido %s responde 422 %s', async (status, error) => {
    const order = await createOrder({
      status,
      data: status === 'COMPLETED' ? completed(hoursAgo(1)) : {},
    });

    const res = await cancel(order.id);

    expect(res.status).toBe(422);
    expect((res.body as ErrorBody).error).toBe(error);
    expect(fake.refundOf(order.id)).toBeUndefined();
  });

  it('R9: o pagamento sem charge_id responde 422 PAYMENT_CHARGE_MISSING', async () => {
    const order = await createOrder({ status: 'PAID', payment: { chargeId: null } });

    const res = await cancel(order.id);

    expect(res.status).toBe(422);
    expect((res.body as ErrorBody).error).toBe('PAYMENT_CHARGE_MISSING');
  });

  it('CA5: o motivo com 2 caracteres responde 400 e nada é reembolsado', async () => {
    const order = await createOrder({ status: 'PAID' });

    const res = await cancel(order.id, 'ab');

    expect(res.status).toBe(400);
    expect(fake.refundOf(order.id)).toBeUndefined();
  });

  it('responde 404 ORDER_NOT_FOUND ao pedido inexistente', async () => {
    const res = await cancel(crypto.randomUUID());

    expect(res.status).toBe(404);
  });

  it('CA22: resolvido com o cancelamento, o pedido sai da aba Problema relatado e o relato continua no detalhe', async () => {
    const order = await createOrder({
      status: 'DELIVERED',
      data: delivered(20, {
        problemDescription: 'Não chegou a carta certa',
        problemReportedAt: hoursAgo(3),
      }),
    });
    const tabOf = () => listOf({ q: codeQuery(order.code), tab: 'PROBLEM_REPORTED' });
    expect((await tabOf()).data).toHaveLength(1);

    const res = await cancel(order.id);

    expect((await tabOf()).data).toEqual([]);
    expect((res.body as Body<{ problem: unknown }>).data.problem).toMatchObject({
      description: 'Não chegou a carta certa',
    });
  });

  it('CA25: dois cancelamentos simultâneos reembolsam uma vez, e o segundo recebe 422 ORDER_ALREADY_CLOSED', async () => {
    const listingId = await fixtures.createListing(users.seller, { availableQuantity: 0 });
    const order = await createOrder({ status: 'PAID', listingId });
    const refund = fake.refund.bind(fake);
    const slowRefund = vi.spyOn(fake, 'refund').mockImplementation(async (input) => {
      await new Promise((resolve) => setTimeout(resolve, 150));
      return refund(input);
    });

    const responses = await Promise.all([cancel(order.id), cancel(order.id)]);

    expect(responses.map(({ status }) => status).sort()).toEqual([200, 422]);
    const failed = responses.find(({ status }) => status === 422);
    expect((failed?.body as ErrorBody).error).toBe('ORDER_ALREADY_CLOSED');
    expect(slowRefund.mock.calls.filter(([input]) => input.orderId === order.id)).toHaveLength(1);
    expect(await auditOf(order.id)).toHaveLength(1);
    expect(await stockOf(listingId)).toBe(1);
  });

  it('CA25: cancelamento e "Liberar agora" simultâneos mudam o pedido uma vez só', async () => {
    const order = await createOrder({
      status: 'DELIVERED',
      seller: users.readySeller,
      data: delivered(20),
    });
    const refund = fake.refund.bind(fake);
    vi.spyOn(fake, 'refund').mockImplementation(async (input) => {
      await new Promise((resolve) => setTimeout(resolve, 150));
      return refund(input);
    });

    const responses = await Promise.all([cancel(order.id), release(order.id)]);

    expect(responses.map(({ status }) => status).sort()).toEqual([200, 422]);
    const failed = responses.find(({ status }) => status === 422);
    expect((failed?.body as ErrorBody).error).toBe('ORDER_ALREADY_CLOSED');
    const refunded = fake.refundOf(order.id) !== undefined;
    const transferred = fake.transferOf(order.id) !== undefined;
    expect([refunded, transferred]).toContain(true);
    expect(refunded && transferred).toBe(false);
    expect(await auditOf(order.id)).toHaveLength(1);
  });
});

describe('POST /api/v1/admin/orders/:id/release (CCD111, R11, R12, R20–R22)', () => {
  it('CA6: libera o pedido com o repasse falhado, conclui, avisa o vendedor e registra a auditoria', async () => {
    const seller = await createSeller('liberar', ready(`acct_fake_${MARKER}_liberar`));
    const order = await createOrder({
      status: 'DELIVERED',
      seller,
      data: delivered(240, { releaseFailedAt: hoursAgo(1) }),
    });

    const res = await release(order.id);

    expect(res.status).toBe(200);
    const transfer = fake.transferOf(order.id);
    expect(transfer).toMatchObject({
      amountInCents: 166250,
      destinationAccountId: `acct_fake_${MARKER}_liberar`,
      sourceChargeId: `ch_fake_${MARKER}_${sequence}`,
    });
    expect((res.body as Body<Record<string, unknown>>).data).toMatchObject({
      status: 'COMPLETED',
      payment: { transferId: transfer?.id, platformFee: '87.50', sellerNetAmount: '1662.50' },
      releasePending: false,
      actions: { canCancel: false, canRelease: false },
    });
    expect(await storedOf(order.id)).toMatchObject({
      status: 'COMPLETED',
      stripeTransferId: transfer?.id,
      releaseFailedAt: null,
    });
    const [audit] = await auditOf(order.id);
    expect(audit).toMatchObject({ action: 'ORDER_PAYMENT_RELEASED', entityType: 'ORDER' });
    expect(audit?.details).toEqual({
      transferId: transfer?.id,
      platformFee: '87.50',
      netAmount: '1662.50',
    });
    await vi.waitFor(() =>
      expect(mailsTo(fixtures.emailOf('liberar')).map(({ subject }) => subject)).toEqual([
        `Pagamento liberado — pedido ${codeQuery(order.code)}`,
      ]),
    );
  });

  it('CA22: resolvido com a liberação, o pedido sai da aba Problema relatado e o relato continua no detalhe', async () => {
    const seller = await createSeller('relato', ready(`acct_fake_${MARKER}_relato`));
    const order = await createOrder({
      status: 'DELIVERED',
      seller,
      data: delivered(20, { problemDescription: 'Demorou muito', problemReportedAt: hoursAgo(3) }),
    });

    const res = await release(order.id);

    expect(res.status).toBe(200);
    expect((await listOf({ q: codeQuery(order.code), tab: 'PROBLEM_REPORTED' })).data).toEqual([]);
    expect((res.body as Body<{ problem: unknown }>).data.problem).toMatchObject({
      description: 'Demorou muito',
    });
  });

  it('CA26: a conta Stripe do vendedor não pronta responde 422 STRIPE_ACCOUNT_NOT_READY, sem transferir', async () => {
    const order = await createOrder({ status: 'DELIVERED', data: delivered(20) });

    const res = await release(order.id);

    expect(res.status).toBe(422);
    expect((res.body as ErrorBody).error).toBe('STRIPE_ACCOUNT_NOT_READY');
    expect(fake.transferOf(order.id)).toBeUndefined();
    const stored = await storedOf(order.id);
    expect(stored.status).toBe('DELIVERED');
    expect(stored.releaseFailedAt).toBeInstanceOf(Date);
    expect(await auditOf(order.id)).toEqual([]);
  });

  it('CA27: a Stripe recusando a transferência responde 502 e o pedido continua entregue, sem auditoria', async () => {
    const order = await createOrder({
      status: 'DELIVERED',
      seller: users.readySeller,
      data: delivered(20),
    });
    vi.spyOn(fake, 'createTransfer').mockRejectedValueOnce(new PaymentProviderError());

    const res = await release(order.id);

    expect(res.status).toBe(502);
    expect((res.body as ErrorBody).error).toBe('PAYMENT_PROVIDER_ERROR');
    const stored = await storedOf(order.id);
    expect(stored).toMatchObject({ status: 'DELIVERED', stripeTransferId: null });
    expect(stored.releaseFailedAt).toBeInstanceOf(Date);
    expect(await auditOf(order.id)).toEqual([]);
  });

  it('R11: o pagamento sem charge_id responde 422 PAYMENT_CHARGE_MISSING', async () => {
    const order = await createOrder({
      status: 'DELIVERED',
      seller: users.readySeller,
      data: delivered(20),
      payment: { chargeId: null },
    });

    const res = await release(order.id);

    expect(res.status).toBe(422);
    expect((res.body as ErrorBody).error).toBe('PAYMENT_CHARGE_MISSING');
  });

  it.each([
    ['COMPLETED', 'ORDER_ALREADY_CLOSED'],
    ['CANCELED', 'ORDER_ALREADY_CLOSED'],
    ['PAID', 'INVALID_ORDER_STATUS'],
    ['AWAITING_PAYMENT', 'INVALID_ORDER_STATUS'],
  ] as const)('CA8: o pedido %s responde 422 %s', async (status, error) => {
    const order = await createOrder({
      status,
      seller: users.readySeller,
      data: status === 'COMPLETED' ? completed(hoursAgo(1)) : {},
    });

    const res = await release(order.id);

    expect(res.status).toBe(422);
    expect((res.body as ErrorBody).error).toBe(error);
  });

  it('responde 404 ORDER_NOT_FOUND ao pedido inexistente', async () => {
    const res = await release(crypto.randomUUID());

    expect(res.status).toBe(404);
  });
});

describe('acesso às rotas de pedidos do admin (CCD111, R1)', () => {
  it('CA10: sem token 401, CUSTOMER e SELLER 403', async () => {
    const anonymous = await request(app()).get(BASE);
    const customer = await get('', {}, users.customer.token);
    const seller = await get('/summary', {}, users.seller.token);

    expect([anonymous.status, customer.status, seller.status]).toEqual([401, 403, 403]);
  });
});
