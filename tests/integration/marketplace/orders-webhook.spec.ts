import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app';
import { paymentReleaseService } from '@/domains/marketplace/orders/orders.module';
import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/prisma';
import { mailProvider } from '@/providers/mail/mail.factory';
import type { InMemoryMailProvider } from '@/providers/mail/memory.mail-provider';
import {
  FAKE_WEBHOOK_SIGNATURE,
  type FakePaymentProvider,
} from '@/providers/payment/fake.payment-provider';
import { PaymentProviderError } from '@/providers/payment/payment.errors';
import { paymentProvider } from '@/providers/payment/payment-provider.instance';

import { MarketplaceFixtures, type TestUser } from './marketplace-fixtures';

const app = createApp();
const fake = paymentProvider as FakePaymentProvider;
const sent = (mailProvider as InMemoryMailProvider).sent;
const MARKER = `webhook-${crypto.randomUUID().slice(0, 8)}`;
const SELLER_ACCOUNT = `acct_fake_${MARKER}`;
const fixtures = new MarketplaceFixtures(MARKER);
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
  seller = await fixtures.createUser('tiago', 'SELLER', {
    stripeAccountId: SELLER_ACCOUNT,
    stripeAccountStatus: 'READY',
  });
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

describe('POST /api/v1/orders/:id/confirm-receipt e POST /api/v1/orders/:id/problem (CCD110)', () => {
  type ErrorBody = {
    error: string;
    message: string;
    details?: { field: string; message: string }[];
  };
  type DetailBody = {
    data: {
      status: string;
      releaseAt: string | null;
      canConfirmReceipt: boolean;
      canReportProblem: boolean;
      problemReportedAt: string | null;
      timeline: { releasedAt: string | null };
    };
  };

  const DAY_IN_MS = 24 * 60 * 60 * 1000;
  const as = (user: TestUser, req: request.Test) =>
    req.set('Authorization', `Bearer ${user.token}`);
  const confirm = (user = buyer, id = current.orderId) =>
    as(user, request(app).post(`/api/v1/orders/${id}/confirm-receipt`));
  const report = (body?: object, user = buyer, id = current.orderId) => {
    const req = as(user, request(app).post(`/api/v1/orders/${id}/problem`));
    return body ? req.send(body) : req;
  };
  const errorOf = (res: request.Response) => res.body as ErrorBody;
  const detailOf = (res: request.Response) => (res.body as DetailBody).data;
  const transfersOf = (orderId: string) =>
    fake.transfers.filter((transfer) => transfer.orderId === orderId);
  const releaseMails = () => sent.filter(({ subject }) => subject.startsWith('Pagamento liberado'));
  const updateOrder = (data: Prisma.OrderUpdateInput) =>
    prisma.order.update({ where: { id: current.orderId }, data });
  const setSellerAccount = (data: Prisma.UserUpdateInput) =>
    prisma.user.update({ where: { id: seller.id }, data });

  async function pay(): Promise<void> {
    await send(fake.webhookFor(current.sessionId, 'completed'));
    await settle();
    sent.length = 0;
  }

  async function deliver(deliveredAt = new Date()): Promise<void> {
    await pay();
    await updateOrder({ status: 'DELIVERED', shippedAt: deliveredAt, deliveredAt });
  }

  afterEach(async () => {
    vi.restoreAllMocks();
    await setSellerAccount({ stripeAccountId: SELLER_ACCOUNT, stripeAccountStatus: 'READY' });
  });

  it('CA4 e CA11: a confirmação transfere a carta menos 5%, conclui o pedido, avisa o vendedor e devolve o detalhe do GET', async () => {
    await deliver();
    const { code } = await stored();

    const res = await confirm();
    await settle();

    const order = await stored();
    const [transfer] = transfersOf(current.orderId);
    expect(res.status).toBe(200);
    expect(detailOf(res)).toMatchObject({
      status: 'COMPLETED',
      releaseAt: null,
      canConfirmReceipt: false,
      canReportProblem: false,
    });
    expect(detailOf(res).timeline.releasedAt).not.toBeNull();
    expect(transfer).toMatchObject({
      amountInCents: 166250,
      destinationAccountId: SELLER_ACCOUNT,
      sourceChargeId: `ch_fake_${current.sessionId}`,
    });
    expect(order).toMatchObject({
      status: 'COMPLETED',
      stripeTransferId: transfer?.id,
      releaseFailedAt: null,
    });
    expect(order.platformFee?.toFixed(2)).toBe('87.50');
    expect(releaseMails().map(({ to, subject }) => [to, subject])).toEqual([
      [
        fixtures.emailOf('tiago'),
        `Pagamento liberado — pedido #PED-${String(code).padStart(5, '0')}`,
      ],
    ]);
    expect(releaseMails()[0]?.text.replaceAll('\u00a0', ' ')).toContain('Você recebe: R$ 1.662,50');
    const read = await as(buyer, request(app).get(`/api/v1/orders/${current.orderId}`));
    expect(res.body).toEqual(read.body);
  });

  it('CA10: o pedido enviado ou já concluído responde 422 INVALID_ORDER_STATUS e não cria outra transferência', async () => {
    await pay();
    await updateOrder({ status: 'SHIPPED' });
    const shipped = await confirm();
    await updateOrder({ status: 'DELIVERED', deliveredAt: new Date() });
    await confirm();

    const again = await confirm();

    expect([shipped.status, errorOf(shipped).error]).toEqual([422, 'INVALID_ORDER_STATUS']);
    expect(errorOf(shipped).message).toBe('Este pedido não pode mais ser confirmado.');
    expect([again.status, errorOf(again).error]).toEqual([422, 'INVALID_ORDER_STATUS']);
    expect(transfersOf(current.orderId)).toHaveLength(1);
  });

  it('CA8: o pedido cancelado responde 422 e nada é transferido', async () => {
    await send(fake.webhookFor(current.sessionId, 'expired'));

    const res = await confirm();

    expect([res.status, errorOf(res).error]).toEqual([422, 'INVALID_ORDER_STATUS']);
    expect(transfersOf(current.orderId)).toEqual([]);
  });

  it('CA11: sem token responde 401 e o pedido de outra pessoa responde 404 nas duas rotas', async () => {
    await deliver();
    const anonymousConfirm = await request(app).post(
      `/api/v1/orders/${current.orderId}/confirm-receipt`,
    );
    const anonymousReport = await request(app).post(`/api/v1/orders/${current.orderId}/problem`);

    const theirsConfirm = await confirm(seller);
    const theirsReport = await report({ description: 'Não é meu.' }, seller);

    expect([anonymousConfirm.status, anonymousReport.status]).toEqual([401, 401]);
    expect([theirsConfirm.status, errorOf(theirsConfirm).error]).toEqual([404, 'ORDER_NOT_FOUND']);
    expect([theirsReport.status, errorOf(theirsReport).error]).toEqual([404, 'ORDER_NOT_FOUND']);
    expect(await stored()).toMatchObject({ status: 'DELIVERED', problemReportedAt: null });
    expect((await confirm(buyer, 'nao-e-uuid')).status).toBe(400);
  });

  it('CA21: sem a conta do vendedor pronta, não chama a Stripe, grava a falha e o job libera quando ela fica pronta', async () => {
    await deliver();
    await setSellerAccount({ stripeAccountStatus: 'VERIFYING' });

    const res = await confirm();

    expect([res.status, errorOf(res).error]).toEqual([422, 'STRIPE_ACCOUNT_NOT_READY']);
    expect(errorOf(res).message).toBe(
      'A conta de recebimento do vendedor ainda não está pronta. O valor fica retido e é liberado assim que ela estiver.',
    );
    expect(transfersOf(current.orderId)).toEqual([]);
    const failed = await stored();
    expect(failed.status).toBe('DELIVERED');
    expect(failed.releaseFailedAt).not.toBeNull();

    await setSellerAccount({ stripeAccountStatus: 'READY' });
    await paymentReleaseService.releaseDue();

    expect(await stored()).toMatchObject({ status: 'COMPLETED', releaseFailedAt: null });
  });

  it('CA21: sem a cobrança do pagamento, responde 422 PAYMENT_CHARGE_MISSING e grava a falha', async () => {
    await deliver();
    await prisma.payment.update({ where: { orderId: current.orderId }, data: { chargeId: null } });

    const res = await confirm();

    expect([res.status, errorOf(res).error]).toEqual([422, 'PAYMENT_CHARGE_MISSING']);
    expect(errorOf(res).message).toBe(
      'Não encontramos a cobrança deste pedido. O valor fica retido até o suporte analisar.',
    );
    expect((await stored()).releaseFailedAt).not.toBeNull();
    expect(transfersOf(current.orderId)).toEqual([]);
  });

  it('CA9: a recusa da Stripe responde 502, mantém o pedido entregue com a falha e o job tenta de novo', async () => {
    await deliver();
    vi.spyOn(fake, 'createTransfer').mockRejectedValueOnce(new PaymentProviderError());

    const res = await confirm();

    expect([res.status, errorOf(res).error]).toEqual([502, 'PAYMENT_PROVIDER_ERROR']);
    const failed = await stored();
    expect(failed).toMatchObject({ status: 'DELIVERED', stripeTransferId: null });
    expect(failed.releaseFailedAt).not.toBeNull();

    await paymentReleaseService.releaseDue();

    expect(await stored()).toMatchObject({ status: 'COMPLETED', releaseFailedAt: null });
    expect(transfersOf(current.orderId)).toHaveLength(1);
  });

  it('CA26: duas confirmações simultâneas criam uma transferência só, e a segunda recebe 422', async () => {
    await deliver();

    const responses = await Promise.all([confirm(), confirm()]);
    await settle();

    expect(responses.map(({ status }) => status).sort()).toEqual([200, 422]);
    expect(responses.map((res) => errorOf(res).error)).toContain('INVALID_ORDER_STATUS');
    expect(transfersOf(current.orderId)).toHaveLength(1);
    expect(releaseMails()).toHaveLength(1);
  });

  it('CA26: a confirmação e o job ao mesmo tempo liberam o pedido uma vez só', async () => {
    await deliver(new Date(Date.now() - 8 * DAY_IN_MS));

    const [res] = await Promise.all([confirm(), paymentReleaseService.releaseDue()]);
    await settle();

    expect([200, 422]).toContain(res.status);
    expect((await stored()).status).toBe('COMPLETED');
    expect(transfersOf(current.orderId)).toHaveLength(1);
    expect(releaseMails()).toHaveLength(1);
  });

  it('CA17: o relato grava a descrição sem os espaços das pontas e a data, suspende a liberação e não manda e-mail', async () => {
    await deliver();

    const res = await report({ description: '  A carta chegou com a borda dobrada.  ' });
    await settle();

    expect(res.status).toBe(200);
    expect(detailOf(res)).toMatchObject({
      status: 'DELIVERED',
      releaseAt: null,
      canConfirmReceipt: true,
      canReportProblem: false,
    });
    expect(detailOf(res).problemReportedAt).not.toBeNull();
    expect(res.body).not.toHaveProperty('data.problemDescription');
    const order = await stored();
    expect(order.problemDescription).toBe('A carta chegou com a borda dobrada.');
    expect(sent).toEqual([]);
  });

  it('CA18: o segundo relato responde 422 PROBLEM_ALREADY_REPORTED, e a confirmação ainda libera o pagamento', async () => {
    await deliver();
    await report({ description: 'Chegou dobrada.' });

    const again = await report({ description: 'Outra descrição.' });
    const confirmed = await confirm();

    expect([again.status, errorOf(again).error]).toEqual([422, 'PROBLEM_ALREADY_REPORTED']);
    expect(confirmed.status).toBe(200);
    expect(await stored()).toMatchObject({
      status: 'COMPLETED',
      problemDescription: 'Chegou dobrada.',
    });
  });

  it('CA15: o pedido enviado também aceita o relato', async () => {
    await pay();
    await updateOrder({ status: 'SHIPPED' });

    const res = await report({ description: 'A carta não chegou.' });

    expect(res.status).toBe(200);
    expect(detailOf(res).canReportProblem).toBe(false);
  });

  it.each([
    ['vazia', { description: '' }, 'Descreva o problema.'],
    ['só com espaços', { description: '    ' }, 'Descreva o problema.'],
    ['com 501 caracteres', { description: 'a'.repeat(501) }, 'Use no máximo 500 caracteres.'],
    ['ausente', undefined, 'Descreva o problema.'],
  ])(
    'CA16: a descrição %s responde 400 VALIDATION_ERROR e nada é gravado',
    async (_case, body, message) => {
      await deliver();

      const res = await report(body);

      expect([res.status, errorOf(res).error]).toEqual([400, 'VALIDATION_ERROR']);
      expect(errorOf(res).details).toEqual([{ field: 'description', message }]);
      expect((await stored()).problemReportedAt).toBeNull();
    },
  );

  it.each([
    ['PAID', async () => pay()],
    ['CANCELED', async () => void (await send(fake.webhookFor(current.sessionId, 'expired')))],
    [
      'COMPLETED',
      async () => {
        await deliver();
        await confirm();
      },
    ],
  ])('CA19: o pedido %s responde 422 INVALID_ORDER_STATUS ao relato', async (_status, prepare) => {
    await prepare();

    const res = await report({ description: 'Problema.' });

    expect([res.status, errorOf(res).error]).toEqual([422, 'INVALID_ORDER_STATUS']);
    expect(errorOf(res).message).toBe('Não é possível relatar problema neste pedido.');
    expect((await stored()).problemReportedAt).toBeNull();
  });

  it('CA7 e CA18: com problema relatado, o job não libera mesmo com o prazo vencido', async () => {
    await deliver(new Date(Date.now() - 30 * DAY_IN_MS));
    await report({ description: 'Chegou outra carta.' });

    await paymentReleaseService.releaseDue();

    expect(await stored()).toMatchObject({ status: 'DELIVERED', stripeTransferId: null });
    expect(transfersOf(current.orderId)).toEqual([]);
  });
});
