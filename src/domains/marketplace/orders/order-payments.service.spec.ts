import { describe, expect, it } from 'vitest';

import type { Transaction, TransactionRunner } from '@/lib/transaction';
import { InMemoryMailProvider } from '@/providers/mail/memory.mail-provider';
import type { MailProvider } from '@/providers/mail/mail.provider';

import type { OrderPaymentsRepository, PaidChange } from './order-payments.repository';
import { OrderPaymentsService } from './order-payments.service';

type Status = 'AWAITING_PAYMENT' | 'PAID' | 'CANCELED';

function setup(mail: MailProvider = new InMemoryMailProvider()) {
  const order = {
    id: 'order-1',
    status: 'AWAITING_PAYMENT' as Status,
    payment: 'PENDING',
    chargeId: null as string | null,
  };
  const listing = { stock: 0 };
  const logs: string[] = [];
  const infos: object[] = [];
  const repository: OrderPaymentsRepository = {
    findSessionId: () => Promise.resolve('cs_1'),
    findOrderIdBySession: (sessionId) => Promise.resolve(sessionId === 'cs_1' ? order.id : null),
    markPaid: (_tx, { chargeId }: PaidChange) => {
      if (order.status !== 'AWAITING_PAYMENT') return Promise.resolve(false);
      Object.assign(order, { status: 'PAID', payment: 'APPROVED', chargeId });
      return Promise.resolve(true);
    },
    cancelUnpaid: () => {
      if (order.status !== 'AWAITING_PAYMENT') return Promise.resolve(null);
      Object.assign(order, { status: 'CANCELED', payment: 'REJECTED' });
      return Promise.resolve('listing-1');
    },
    findSaleNotice: () =>
      Promise.resolve({
        code: 7,
        itemsAmount: 1750,
        paidAt: new Date('2026-11-28T15:00:00Z'),
        cardName: 'Lionel Messi',
        seller: { email: 'tiago@cromocard.dev', name: 'Tiago' },
      }),
  };
  const transaction: TransactionRunner = (work) => work({} as Transaction);
  const service = new OrderPaymentsService({
    repository,
    listings: {
      release: () => {
        listing.stock += 1;
        return Promise.resolve();
      },
    },
    transaction,
    mail,
    orderUrl: (id) => `https://web/pedidos/${id}`,
    logger: {
      info: (details) => infos.push(details),
      warn: (_d, message) => logs.push(message),
      error: (_d, message) => logs.push(message),
    },
  });
  return { service, order, listing, logs, infos, repository };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const completed = { id: 'evt_1', sessionId: 'cs_1', chargeId: 'ch_1' };

describe('OrderPaymentsService.complete', () => {
  it('CA3: deixa o pedido PAID, o pagamento APPROVED com a cobrança e avisa o vendedor por e-mail', async () => {
    const mail = new InMemoryMailProvider();
    const { service, order } = setup(mail);

    await service.complete(completed);
    await settle();

    expect(order).toMatchObject({ status: 'PAID', payment: 'APPROVED', chargeId: 'ch_1' });
    expect(mail.sent.map(({ to, subject }) => [to, subject])).toEqual([
      ['tiago@cromocard.dev', 'Você vendeu Lionel Messi — envie até 30/11'],
    ]);
    expect(mail.sent[0]?.text).toContain('#PED-00007');
  });

  it('CA4/CA28: o mesmo evento de novo não muda nada nem manda outro e-mail', async () => {
    const mail = new InMemoryMailProvider();
    const { service } = setup(mail);

    await service.complete(completed);
    await service.complete(completed);
    await settle();

    expect(mail.sent).toHaveLength(1);
  });

  it('R12: a falha do e-mail fica no log e não desfaz o pagamento', async () => {
    const failing: MailProvider = { send: () => Promise.reject(new Error('SMTP fora do ar')) };
    const { service, order, logs } = setup(failing);

    await service.complete(completed);
    await settle();

    expect(order.status).toBe('PAID');
    expect(logs).toContain('Falha ao avisar o vendedor da venda paga');
  });

  it('R13: evento de sessão sem pedido só vai para o log', async () => {
    const { service, order, logs } = setup();

    await service.complete({ ...completed, sessionId: 'cs_desconhecida' });

    expect(order.status).toBe('AWAITING_PAYMENT');
    expect(logs).toEqual(['Evento de pagamento sem pedido']);
  });
});

describe('OrderPaymentsService.expire', () => {
  it('CA11: cancela o pedido, rejeita o pagamento e devolve a carta ao estoque', async () => {
    const { service, order, listing, infos } = setup();

    await service.expire({ id: 'evt_2', sessionId: 'cs_1' });

    expect(order).toMatchObject({ status: 'CANCELED', payment: 'REJECTED' });
    expect(listing.stock).toBe(1);
    expect(infos).toContainEqual(
      expect.objectContaining({
        eventId: 'evt_2',
        origin: 'checkout.session.expired',
        orderId: order.id,
      }),
    );
  });

  it('CA4: o expired depois do completed não cancela nem devolve a unidade', async () => {
    const { service, order, listing } = setup();

    await service.complete(completed);
    await service.expire({ id: 'evt_2', sessionId: 'cs_1' });
    await service.expire({ id: 'evt_2', sessionId: 'cs_1' });

    expect(order.status).toBe('PAID');
    expect(listing.stock).toBe(0);
  });

  it('R12: evento sem cobrança grava o pagamento aprovado com chargeId nulo', async () => {
    const { service, order } = setup();

    await service.complete({ id: 'evt_2', sessionId: 'cs_1' });

    expect(order).toMatchObject({ status: 'PAID', payment: 'APPROVED', chargeId: null });
  });

  it('R29: pedido sem os dados da venda não manda e-mail', async () => {
    const mail = new InMemoryMailProvider();
    const { service, order, repository } = setup(mail);
    repository.findSaleNotice = () => Promise.resolve(null);

    await service.complete(completed);
    await settle();

    expect(order.status).toBe('PAID');
    expect(mail.sent).toEqual([]);
  });
});

describe('OrderPaymentsService.expire — sessão desconhecida', () => {
  it('R13: expired de uma sessão sem pedido só registra o aviso e não muda nada', async () => {
    const { service, order, listing, logs } = setup();

    await service.expire({ id: 'evt_3', sessionId: 'cs_outra' });

    expect([order.status, listing.stock]).toEqual(['AWAITING_PAYMENT', 0]);
    expect(logs).toEqual(['Evento de pagamento sem pedido']);
  });
});
