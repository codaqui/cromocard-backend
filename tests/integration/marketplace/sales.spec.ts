import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import { paymentReleaseService } from '@/domains/marketplace/orders/orders.module';
import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/prisma';
import { mailProvider } from '@/providers/mail/mail.factory';
import type { InMemoryMailProvider } from '@/providers/mail/memory.mail-provider';
import {
  FAKE_LABEL_REJECTION,
  FAKE_WEBHOOK_SECRET,
  FAKE_ZIP_CODE_LABEL_PAID_THEN_FAILED,
  FAKE_ZIP_CODE_LABEL_PAID_THEN_REJECTED,
  FAKE_ZIP_CODE_LABEL_REJECTED,
} from '@/providers/shipping/fake.shipping-provider';
import { signShippingWebhook } from '@/providers/shipping/shipping-webhook';

import { MarketplaceFixtures, type TestUser } from './marketplace-fixtures';

const app = createApp();
const marker = `vendas-${crypto.randomUUID().slice(0, 8)}`;
const fixtures = new MarketplaceFixtures(marker);
const sentMails = (mailProvider as InMemoryMailProvider).sent;
const HOUR_IN_MS = 3_600_000;
const hoursAgo = (hours: number) => new Date(Date.now() - hours * HOUR_IN_MS);
const randomCpf = () => String(Math.floor(Math.random() * 1e11)).padStart(11, '0');

let elisa: TestUser;
let semFone: TestUser;
let fabio: TestUser;
let ana: TestUser;
let semCpf: TestUser;
let listingId: string;
let anaAddress: string;
let rejectedAddress: string;
let paidThenFailedAddress: string;
let paidThenRejectedAddress: string;

const ids = {
  paid: '',
  concurrent: '',
  jadlog: '',
  rejected: '',
  shipped: '',
  delivered: '',
  old: '',
  canceled: '',
  awaiting: '',
  fabio: '',
  semFone: '',
};
const SHIPPED_LABEL = `lbl-${marker}`;

type OrderData = Partial<Prisma.OrderUncheckedCreateInput>;

async function createOrder(seller: TestUser, data: OrderData) {
  const order = await prisma.order.create({
    data: {
      listingId,
      buyerId: ana.id,
      sellerId: seller.id,
      shippingAddressId: anaAddress,
      itemsAmount: '1750.00',
      shippingAmount: '38.40',
      totalAmount: '1788.40',
      shippingMethod: 'Correios SEDEX',
      shippingService: '2',
      status: 'PAID',
      paidAt: hoursAgo(1),
      createdAt: hoursAgo(2),
      ...data,
    },
  });
  return order.id;
}

const asUser = (user: TestUser, req: request.Test) =>
  req.set('Authorization', `Bearer ${user.token}`);
const get = (user: TestUser, path: string) =>
  asUser(user, request(app).get(`/api/v1/sales${path}`));
const purchase = (user: TestUser, id: string, body: object = {}) =>
  asUser(user, request(app).post(`/api/v1/sales/${id}/shipping-label`)).send(body);
const dataOf = <T>(res: request.Response) => (res.body as { data: T }).data;
const orderOf = (id: string) => prisma.order.findUniqueOrThrow({ where: { id } });
const mailsToAna = () => sentMails.filter(({ to }) => to === fixtures.emailOf('ana'));

beforeAll(async () => {
  await fixtures.setup();
  elisa = await fixtures.createUser('elisa', 'SELLER', {
    cpf: randomCpf(),
    phone: '21987654321',
  });
  semFone = await fixtures.createUser('semfone', 'SELLER', { cpf: randomCpf() });
  fabio = await fixtures.createUser('fabio', 'SELLER');
  ana = await fixtures.createUser('ana', 'CUSTOMER', {
    name: `Ana Beatriz ${marker} Lima`,
    cpf: randomCpf(),
    phone: '11987654321',
  });
  semCpf = await fixtures.createUser('semcpf', 'CUSTOMER', { phone: '11912345678' });
  await Promise.all([elisa, semFone, fabio].map((seller) => fixtures.createAddress(seller)));
  anaAddress = await fixtures.createAddress(ana, { zipCode: '01304-001' });
  rejectedAddress = await fixtures.createAddress(ana, {
    zipCode: FAKE_ZIP_CODE_LABEL_REJECTED,
    isPrimary: false,
  });
  paidThenFailedAddress = await fixtures.createAddress(ana, {
    zipCode: FAKE_ZIP_CODE_LABEL_PAID_THEN_FAILED,
    isPrimary: false,
  });
  paidThenRejectedAddress = await fixtures.createAddress(ana, {
    zipCode: FAKE_ZIP_CODE_LABEL_PAID_THEN_REJECTED,
    isPrimary: false,
  });
  listingId = await fixtures.createListing(elisa);
  ids.paid = await createOrder(elisa, {});
  ids.concurrent = await createOrder(elisa, { createdAt: hoursAgo(3) });
  ids.jadlog = await createOrder(elisa, {
    shippingMethod: 'Jadlog .Package',
    shippingService: '3',
    createdAt: hoursAgo(4),
  });
  ids.rejected = await createOrder(elisa, {
    shippingAddressId: rejectedAddress,
    createdAt: hoursAgo(5),
  });
  ids.shipped = await createOrder(elisa, {
    status: 'SHIPPED',
    shippingMethod: 'Jadlog .Package',
    shippingLabelId: SHIPPED_LABEL,
    trackingCode: 'ME123',
    trackingUrl: 'https://www.melhorrastreio.com.br/rastreio/ME123',
    shippedAt: hoursAgo(10),
    createdAt: hoursAgo(30),
  });
  ids.delivered = await createOrder(elisa, {
    status: 'DELIVERED',
    deliveredAt: hoursAgo(72),
    createdAt: hoursAgo(120),
  });
  ids.old = await createOrder(elisa, {
    status: 'COMPLETED',
    deliveredAt: hoursAgo(900),
    createdAt: hoursAgo(960),
  });
  ids.canceled = await createOrder(elisa, { status: 'CANCELED', paidAt: null });
  ids.awaiting = await createOrder(elisa, { status: 'AWAITING_PAYMENT', paidAt: null });
  ids.fabio = await createOrder(fabio, {});
  ids.semFone = await createOrder(semFone, {});
});

afterAll(async () => {
  await fixtures.cleanup();
});

describe('GET /api/v1/sales', () => {
  it('CA8: pede login, recusa o cliente e só deixa o vendedor', async () => {
    expect((await request(app).get('/api/v1/sales')).status).toBe(401);
    expect((await get(ana, '')).status).toBe(403);
  });

  it('CA1, CA14: abre em Aguardando envio com as contagens, os cartões e o comprador com a inicial do sobrenome', async () => {
    const res = await get(elisa, '');

    const body = res.body as {
      data: { id: string; shipBy: string; buyer: { displayName: string } }[];
      meta: { counts: Record<string, number>; summary: Record<string, unknown> };
    };
    expect(res.status).toBe(200);
    expect(body.data.map(({ id }) => id)).toEqual([
      ids.paid,
      ids.concurrent,
      ids.jadlog,
      ids.rejected,
    ]);
    expect(body.data[0]?.buyer.displayName).toBe(`Ana Beatriz ${marker} L.`);
    const { paidAt } = await orderOf(ids.paid);
    expect(new Date(body.data[0]?.shipBy ?? '').getTime()).toBe(
      (paidAt as Date).getTime() + 48 * HOUR_IN_MS,
    );
    expect(body.meta.counts).toEqual({ PAID: 4, SHIPPED: 1, DELIVERED: 1, CANCELED: 1 });
    expect(body.meta.summary).toMatchObject({
      awaitingShipment: 4,
      inTransit: 1,
      inTransitCarriers: ['Jadlog'],
    });
  });

  it('CA15: o concluído de 40 dias só aparece no período de 90 dias', async () => {
    const thirty = dataOf<{ id: string }[]>(await get(elisa, '?tab=DELIVERED'));
    const ninety = dataOf<{ id: string }[]>(await get(elisa, '?tab=DELIVERED&period=90'));

    expect(thirty.map(({ id }) => id)).toEqual([ids.delivered]);
    expect(ninety.map(({ id }) => id)).toEqual([ids.delivered, ids.old]);
  });

  it('recusa aba ou período inválidos', async () => {
    expect((await get(elisa, '?period=15')).status).toBe(400);
  });
});

describe('GET /api/v1/sales/:id', () => {
  it('CA2: traz o endereço com o nome completo, o pacote, o remetente e o líquido', async () => {
    const res = await get(elisa, `/${ids.paid}`);

    expect(res.status).toBe(200);
    expect(dataOf(res)).toMatchObject({
      shippingAddress: { recipientName: `Ana Beatriz ${marker} Lima`, zipCode: '01304-001' },
      package: { lengthCm: 16, widthCm: 11, heightCm: 2, weightKg: 0.1, declaredValue: '1750.00' },
      sender: { street: 'Avenida Paulista', number: '1000', city: 'São Paulo', state: 'SP' },
      senderMissing: [],
      netAmount: '1662.50',
      releaseDays: 7,
    });
  });

  it.each([
    ['de outro vendedor', () => ids.fabio],
    ['aguardando pagamento', () => ids.awaiting],
  ])('CA8: responde 404 ao pedido %s', async (_case, id) => {
    expect((await get(elisa, `/${id()}`)).status).toBe(404);
  });
});

describe('POST /api/v1/sales/:id/shipping-label', () => {
  it('CA19: a Jadlog lista as agências da cidade e exige uma na compra', async () => {
    const agencies = dataOf<{ id: string }[]>(await get(elisa, `/${ids.jadlog}/agencies`));
    const withoutAgency = await purchase(elisa, ids.jadlog);
    const withAgency = await purchase(elisa, ids.jadlog, { agencyId: agencies[0]?.id });

    expect(agencies).toHaveLength(2);
    expect(withoutAgency.status).toBe(400);
    expect(withAgency.status).toBe(200);
  });

  it('CA3: compra a etiqueta, grava o envio e avisa o comprador por e-mail', async () => {
    const before = mailsToAna().length;

    const res = await purchase(elisa, ids.paid);

    const label = dataOf<{ trackingCode: string; trackingUrl: string; postBy: string }>(res);
    expect(res.status).toBe(200);
    expect(await orderOf(ids.paid)).toMatchObject({
      status: 'SHIPPED',
      trackingCode: label.trackingCode,
      trackingUrl: label.trackingUrl,
      shippingLabelId: expect.stringMatching(/^fake-/) as string,
      shippedAt: expect.any(Date) as Date,
    });
    expect(mailsToAna().length).toBe(before + 1);
    expect(mailsToAna().at(-1)?.text).toContain(label.trackingCode);
  });

  it('CA7: o pedido já enviado responde 422 e não compra outra etiqueta', async () => {
    const { shippingLabelId } = await orderOf(ids.paid);

    const res = await purchase(elisa, ids.paid);

    expect(res.status).toBe(422);
    expect((res.body as { error: string }).error).toBe('INVALID_ORDER_STATUS');
    expect((await orderOf(ids.paid)).shippingLabelId).toBe(shippingLabelId);
  });

  it('CA10: duas compras simultâneas do mesmo pedido geram uma etiqueta só', async () => {
    const before = mailsToAna().length;

    const results = await Promise.all([
      purchase(elisa, ids.concurrent),
      purchase(elisa, ids.concurrent),
    ]);

    expect(results.map(({ status }) => status).sort()).toEqual([200, 422]);
    expect(mailsToAna().length).toBe(before + 1);
  });

  it('CA8: a compra da etiqueta pede login e recusa o cliente', async () => {
    const orderId = await createOrder(elisa, { createdAt: hoursAgo(9) });
    const path = `/api/v1/sales/${orderId}/shipping-label`;

    expect((await request(app).post(path).send({})).status).toBe(401);
    expect((await asUser(ana, request(app).post(path)).send({})).status).toBe(403);
    expect(await orderOf(orderId)).toMatchObject({ status: 'PAID', shippingLabelId: null });
  });

  it('CA24: o comprador sem CPF recebe 422 com o campo que falta, e o pedido continua Pago', async () => {
    const orderId = await createOrder(elisa, { buyerId: semCpf.id, createdAt: hoursAgo(7) });

    const res = await purchase(elisa, orderId);

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({
      error: 'BUYER_DATA_REQUIRED',
      details: [{ field: 'cpf' }],
    });
    expect(await orderOf(orderId)).toMatchObject({ status: 'PAID', shippingLabelId: null });
  });

  it('CA25: a etiqueta paga e recusada na geração é solta, e o pedido continua Pago sem etiqueta', async () => {
    const orderId = await createOrder(elisa, {
      shippingAddressId: paidThenRejectedAddress,
      createdAt: hoursAgo(8),
    });

    const res = await purchase(elisa, orderId);

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ error: 'SHIPPING_LABEL_REJECTED' });
    expect(await orderOf(orderId)).toMatchObject({ status: 'PAID', shippingLabelId: null });
  });

  it('CA5: a recusa traz o motivo e o pedido continua Pago', async () => {
    const res = await purchase(elisa, ids.rejected);

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({
      error: 'SHIPPING_LABEL_REJECTED',
      details: [{ field: 'reason', message: FAKE_LABEL_REJECTION }],
    });
    expect(await orderOf(ids.rejected)).toMatchObject({ status: 'PAID', shippingLabelId: null });
  });

  it('CA10: se a etiqueta já paga falha ao gerar, o retry retoma a mesma etiqueta sem comprar outra', async () => {
    const orderId = await createOrder(elisa, {
      shippingAddressId: paidThenFailedAddress,
      createdAt: hoursAgo(6),
    });
    const before = mailsToAna().length;

    const failed = await purchase(elisa, orderId);

    expect(failed.status).toBe(502);
    const paid = await orderOf(orderId);
    expect(paid).toMatchObject({ status: 'PAID' });
    expect(paid.shippingLabelId).toMatch(/^fake-/);
    expect(mailsToAna().length).toBe(before);

    const retried = await purchase(elisa, orderId);

    expect(retried.status).toBe(200);
    expect(await orderOf(orderId)).toMatchObject({
      status: 'SHIPPED',
      shippingLabelId: paid.shippingLabelId,
    });
    expect(mailsToAna().length).toBe(before + 1);
  });

  it('CA20: o vendedor sem telefone recebe 422 com o campo que falta', async () => {
    const res = await purchase(semFone, ids.semFone);

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({
      error: 'SENDER_DATA_REQUIRED',
      details: [{ field: 'phone' }],
    });
  });

  it('CA19: sem corpo nenhum, a compra da Jadlog também pede a agência', async () => {
    const id = await createOrder(elisa, {
      shippingMethod: 'Jadlog .Package',
      shippingService: '3',
    });

    const res = await asUser(elisa, request(app).post(`/api/v1/sales/${id}/shipping-label`));

    expect(res.status).toBe(400);
    expect((await orderOf(id)).status).toBe('PAID');
  });

  it('CA8: o pedido de outro vendedor responde 404', async () => {
    expect((await purchase(elisa, ids.fabio)).status).toBe(404);
  });
});

describe('GET /api/v1/sales/:id/shipping-label', () => {
  it('CA4: devolve o link para imprimir a etiqueta, que abre a página de exemplo do frete falso', async () => {
    const res = await get(elisa, `/${ids.shipped}/shipping-label`);
    const { url } = dataOf<{ url: string }>(res);
    const page = await request(app).get(new URL(url).pathname);

    expect(res.status).toBe(200);
    expect(url).toContain(`/api/v1/shipping/fake-labels/${SHIPPED_LABEL}`);
    expect(page.status).toBe(200);
    expect(page.text).toContain('Etiqueta de exemplo');
  });

  it('responde 404 ao pedido sem etiqueta', async () => {
    expect((await get(elisa, `/${ids.rejected}/shipping-label`)).status).toBe(404);
  });
});

describe('POST /api/v1/shipping/webhook', () => {
  const send = (payload: unknown, sign = true) => {
    const body = JSON.stringify(payload);
    const signature = sign
      ? signShippingWebhook(Buffer.from(body), FAKE_WEBHOOK_SECRET)
      : 'invalida';
    return request(app)
      .post('/api/v1/shipping/webhook')
      .set('Content-Type', 'application/json')
      .set('X-ME-Signature', signature)
      .send(body);
  };
  const posted = (id: string) => ({
    event: 'order.posted',
    data: { id, tracking: 'AA123456789BR', posted_at: '2026-11-20T09:15:00Z' },
  });

  it('CA21: recusa a assinatura inválida sem mudar o pedido', async () => {
    const res = await send(posted(SHIPPED_LABEL), false);

    expect(res.status).toBe(400);
    expect((await orderOf(ids.shipped)).trackingCode).toBe('ME123');
  });

  it('CA21: a postagem grava a data real e o código da transportadora, e repetir não muda nada', async () => {
    const first = await send(posted(SHIPPED_LABEL));
    const again = await send(posted(SHIPPED_LABEL));

    expect([first.status, again.status]).toEqual([200, 200]);
    expect(await orderOf(ids.shipped)).toMatchObject({
      shippedAt: new Date('2026-11-20T09:15:00Z'),
      trackingCode: 'AA123456789BR',
      trackingUrl: 'https://www.melhorrastreio.com.br/rastreio/AA123456789BR',
    });
  });

  it('CA21: a postagem sem código grava a data e mantém o rastreio da compra', async () => {
    const labelId = `sem-codigo-${marker}`;
    const id = await createOrder(elisa, {
      status: 'SHIPPED',
      shippingLabelId: labelId,
      trackingCode: 'ME456',
      trackingUrl: 'https://www.melhorrastreio.com.br/rastreio/ME456',
      shippedAt: hoursAgo(5),
    });

    const res = await send({
      event: 'order.posted',
      data: { id: labelId, posted_at: '2026-11-21T10:00:00Z' },
    });

    expect(res.status).toBe(200);
    expect(await orderOf(id)).toMatchObject({
      shippedAt: new Date('2026-11-21T10:00:00Z'),
      trackingCode: 'ME456',
      trackingUrl: 'https://www.melhorrastreio.com.br/rastreio/ME456',
    });
  });

  it('CA21: recusa o corpo que não é JSON sem mudar o pedido', async () => {
    const res = await request(app)
      .post('/api/v1/shipping/webhook')
      .set('Content-Type', 'text/plain')
      .send('order.posted');

    expect(res.status).toBe(400);
    expect((await orderOf(ids.shipped)).trackingCode).not.toBeNull();
  });

  it('CA21: a etiqueta desconhecida responde 200 sem mudar nada', async () => {
    const res = await send(posted(`desconhecida-${marker}`));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ received: true });
  });
});

describe('POST /api/v1/shipping/webhook — entrega (CCD110)', () => {
  const send = (event: string, data: Record<string, unknown>) => {
    const body = JSON.stringify({ event, data });
    return request(app)
      .post('/api/v1/shipping/webhook')
      .set('Content-Type', 'application/json')
      .set('X-ME-Signature', signShippingWebhook(Buffer.from(body), FAKE_WEBHOOK_SECRET))
      .send(body);
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 100));
  const shippedWithLabel = async (labelId: string, data: OrderData = {}) =>
    createOrder(elisa, {
      status: 'SHIPPED',
      shippingLabelId: labelId,
      trackingCode: 'ME789',
      shippedAt: hoursAgo(20),
      ...data,
    });
  const deliveryMailsOf = (orderId: string) =>
    mailsToAna().filter(({ text }) => text.includes(`/pedidos/${orderId}`));

  it('CA1: marca o pedido enviado como entregue no horário de Brasília e manda o e-mail ao comprador', async () => {
    const labelId = `entrega-${marker}`;
    const id = await shippedWithLabel(labelId);
    const { code } = await orderOf(id);

    const res = await send('order.delivered', {
      id: labelId,
      delivered_at: '2026-11-22T18:40:00+00:00',
    });
    await settle();

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ received: true });
    expect(await orderOf(id)).toMatchObject({
      status: 'DELIVERED',
      deliveredAt: new Date('2026-11-22T18:40:00Z'),
    });
    const [mail] = deliveryMailsOf(id);
    expect(mail?.subject).toBe(
      `Sua carta ${marker} Lionel Messi foi entregue — confira e confirme o recebimento`,
    );
    expect(mail?.text).toContain(`#PED-${String(code).padStart(5, '0')}`);
    expect(mail?.text).toContain('liberado ao vendedor em 29/11/2026');
  });

  it('CA2: o mesmo aviso de novo responde 200, não muda a data e não repete o e-mail', async () => {
    const labelId = `repetida-${marker}`;
    const id = await shippedWithLabel(labelId);
    await send('order.delivered', { id: labelId, delivered_at: '2026-11-22T18:40:00+00:00' });

    const again = await send('order.delivered', {
      id: labelId,
      delivered_at: '2026-11-23T12:00:00+00:00',
    });
    await settle();

    expect(again.status).toBe(200);
    expect((await orderOf(id)).deliveredAt).toEqual(new Date('2026-11-22T18:40:00Z'));
    expect(deliveryMailsOf(id)).toHaveLength(1);
  });

  it('CA2: a entrega de etiqueta desconhecida responde 200 sem mudar nada', async () => {
    const before = await orderOf(ids.shipped);

    const res = await send('order.delivered', { id: `desconhecida-${marker}` });

    expect(res.status).toBe(200);
    expect(await orderOf(ids.shipped)).toEqual(before);
  });

  it.each(['order.undelivered', 'order.cancelled'])(
    'CA23: o %s responde 200 e o pedido não muda',
    async (event) => {
      const labelId = `${event}-${marker}`;
      const id = await shippedWithLabel(labelId);

      const res = await send(event, { id: labelId });

      expect(res.status).toBe(200);
      expect(await orderOf(id)).toMatchObject({ status: 'SHIPPED', deliveredAt: null });
    },
  );

  it('CA19: com problema relatado, o pedido fica entregue e o job não libera o pagamento', async () => {
    const labelId = `problema-${marker}`;
    const id = await shippedWithLabel(labelId, { problemReportedAt: hoursAgo(30) });

    await send('order.delivered', { id: labelId, delivered_at: '2026-11-01T13:00:00+00:00' });
    await paymentReleaseService.releaseDue();

    expect(await orderOf(id)).toMatchObject({
      status: 'DELIVERED',
      deliveredAt: new Date('2026-11-01T13:00:00Z'),
      stripeTransferId: null,
      releasedAt: null,
    });
  });
});
