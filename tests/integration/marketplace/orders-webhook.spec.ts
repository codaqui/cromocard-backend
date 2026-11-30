import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import { prisma } from '@/lib/prisma';
import { mailProvider } from '@/providers/mail/mail.factory';
import type { InMemoryMailProvider } from '@/providers/mail/memory.mail-provider';
import {
  FAKE_WEBHOOK_SIGNATURE,
  type FakePaymentProvider,
} from '@/providers/payment/fake.payment-provider';
import { paymentProvider } from '@/providers/payment/payment-provider.instance';

import { MarketplaceFixtures, type TestUser } from './marketplace-fixtures';

const app = createApp();
const fake = paymentProvider as FakePaymentProvider;
const sent = (mailProvider as InMemoryMailProvider).sent;
const fixtures = new MarketplaceFixtures(`webhook-${crypto.randomUUID().slice(0, 8)}`);
let seller: TestUser;
let buyer: TestUser;
let addressId: string;
let current: { orderId: string; sessionId: string; listingId: string };

const send = ({ rawBody, signature }: { rawBody: Buffer; signature: string }) =>
  request(app)
    .post('/api/v1/payments/webhook')
    .set('Stripe-Signature', signature)
    .set('Content-Type', 'application/json')
    .send(rawBody.toString('utf8'));

const stored = () =>
  prisma.order.findUniqueOrThrow({
    where: { id: current.orderId },
    include: { payment: true, listing: true },
  });

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

beforeAll(async () => {
  await fixtures.setup();
  seller = await fixtures.createUser('tiago', 'SELLER');
  buyer = await fixtures.createUser('ana', 'CUSTOMER', { cpf: '67891234582' });
  await fixtures.createAddress(seller, { zipCode: '04538-132' });
  addressId = await fixtures.createAddress(buyer, { zipCode: '01310-200' });
});

beforeEach(async () => {
  const listingId = await fixtures.createListing(seller);
  const res = await request(app)
    .post('/api/v1/orders')
    .set('Authorization', `Bearer ${buyer.token}`)
    .send({ listingId, addressId, shippingServiceId: '2' });
  const orderId = (res.body as { data: { order: { id: string } } }).data.order.id;
  const payment = await prisma.payment.findUniqueOrThrow({ where: { orderId } });
  current = { orderId, listingId, sessionId: payment.gatewayReference ?? '' };
  sent.length = 0;
});

afterAll(() => fixtures.cleanup());

describe('POST /api/v1/payments/webhook — pedidos', () => {
  it('CA3/CA28: completed deixa o pedido PAID, o pagamento APPROVED e manda um e-mail ao vendedor', async () => {
    const res = await send(fake.webhookFor(current.sessionId, 'completed'));
    await settle();

    const order = await stored();
    expect(res.status).toBe(200);
    expect(order).toMatchObject({ status: 'PAID' });
    expect(order.paidAt).not.toBeNull();
    expect(order.payment).toMatchObject({
      status: 'APPROVED',
      chargeId: `ch_fake_${current.sessionId}`,
    });
    expect(sent.map(({ to, subject }) => [to, subject.startsWith('Você vendeu')])).toEqual([
      [`${fixtures.emailOf('tiago')}`, true],
    ]);
  });

  it('CA4: o mesmo evento de novo responde 200 e não muda nada nem repete o e-mail', async () => {
    await send(fake.webhookFor(current.sessionId, 'completed'));
    const before = await stored();

    const res = await send(fake.webhookFor(current.sessionId, 'completed'));
    await settle();

    const after = await stored();
    expect(res.status).toBe(200);
    expect(after.updatedAt).toEqual(before.updatedAt);
    expect(sent).toHaveLength(1);
  });

  it('CA4: assinatura inválida responde 400 e nada muda', async () => {
    const { rawBody } = fake.webhookFor(current.sessionId, 'completed');

    const res = await send({ rawBody, signature: 'assinatura-falsa' });

    expect(res.status).toBe(400);
    expect((await stored()).status).toBe('AWAITING_PAYMENT');
  });

  it('CA12: cartão recusado (evento que o pedido não trata) responde 200 e o pedido continua aguardando', async () => {
    const declined = { id: 'evt_card_declined', type: 'ignored' };

    const res = await send({
      rawBody: Buffer.from(JSON.stringify(declined)),
      signature: FAKE_WEBHOOK_SIGNATURE,
    });

    const order = await stored();
    expect(res.status).toBe(200);
    expect(order.status).toBe('AWAITING_PAYMENT');
    expect(order.payment?.status).toBe('PENDING');
    expect(order.listing.availableQuantity).toBe(0);
  });

  it('CA11: expired cancela com o motivo, rejeita o pagamento e devolve a unidade', async () => {
    const res = await send(fake.webhookFor(current.sessionId, 'expired'));

    const order = await stored();
    expect(res.status).toBe(200);
    expect(order).toMatchObject({ status: 'CANCELED', cancelReason: 'pagamento não concluído' });
    expect(order.payment?.status).toBe('REJECTED');
    expect(order.listing.availableQuantity).toBe(1);
  });

  it('CA4: expired depois de completed não cancela nem devolve a unidade', async () => {
    await send(fake.webhookFor(current.sessionId, 'completed'));

    await send(fake.webhookFor(current.sessionId, 'expired'));

    const order = await stored();
    expect(order.status).toBe('PAID');
    expect(order.listing.availableQuantity).toBe(0);
  });
});

describe('GET /api/v1/orders/:id e POST /api/v1/orders/:id/cancel-checkout', () => {
  const asBuyer = (req: request.Test) => req.set('Authorization', `Bearer ${buyer.token}`);

  it('CA3: o comprador lê o pedido; o vendedor recebe 404', async () => {
    const mine = await asBuyer(request(app).get(`/api/v1/orders/${current.orderId}`));
    const theirs = await request(app)
      .get(`/api/v1/orders/${current.orderId}`)
      .set('Authorization', `Bearer ${seller.token}`);

    expect(mine.status).toBe(200);
    expect((mine.body as { data: { status: string; cardName: string } }).data).toMatchObject({
      status: 'AWAITING_PAYMENT',
    });
    expect(theirs.status).toBe(404);
  });

  it('CA11: a volta pelo cancel_url expira a sessão e cancela na hora, devolvendo a unidade', async () => {
    const res = await asBuyer(
      request(app).post(`/api/v1/orders/${current.orderId}/cancel-checkout`),
    );

    const order = await stored();
    expect((res.body as { data: { status: string } }).data.status).toBe('CANCELED');
    expect(fake.sessionById(current.sessionId)?.status).toBe('expired');
    expect([order.payment?.status, order.listing.availableQuantity]).toEqual(['REJECTED', 1]);
  });

  it('CA4: o expired que chega depois do cancelamento não devolve a unidade de novo', async () => {
    await asBuyer(request(app).post(`/api/v1/orders/${current.orderId}/cancel-checkout`));

    await send(fake.webhookFor(current.sessionId, 'expired'));

    expect((await stored()).listing.availableQuantity).toBe(1);
  });
});
