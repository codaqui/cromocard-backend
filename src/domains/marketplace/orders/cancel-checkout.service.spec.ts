import { describe, expect, it } from 'vitest';

import type { Transaction } from '@/lib/transaction';
import { PaymentProviderError } from '@/providers/payment/payment.errors';

import { CancelCheckoutService } from './cancel-checkout.service';
import type { OrderResult } from './order.view';
import { OrderNotFoundError } from './orders.errors';

type Status = OrderResult['status'];

function setup(status: Status, expireFails = false, sessionId: string | null = 'cs_1') {
  const order: OrderResult = {
    id: 'order-1',
    code: 1,
    status,
    cardName: 'Lionel Messi',
    totalAmount: '1788.40',
    cancelReason: null,
    listingId: 'listing',
  };
  const expired: string[] = [];
  const warnings: string[] = [];
  const service = new CancelCheckoutService({
    orders: {
      findForBuyer: (id, buyerId) =>
        id === order.id && buyerId === 'buyer'
          ? Promise.resolve({ ...order })
          : Promise.reject(new OrderNotFoundError()),
    },
    sessions: { findSessionId: () => Promise.resolve(sessionId) },
    payments: {
      expireCheckoutSession: (sessionId) => {
        if (expireFails) return Promise.reject(new PaymentProviderError());
        expired.push(sessionId);
        return Promise.resolve();
      },
    },
    cancelUnpaid: () => {
      Object.assign(order, { status: 'CANCELED', cancelReason: 'pagamento não concluído' });
      return Promise.resolve();
    },
    transaction: (work) => work({} as Transaction),
    logger: { warn: (_details, message) => warnings.push(message) },
  });
  return { service, expired, warnings };
}

describe('CancelCheckoutService', () => {
  it('CA11: na volta pelo cancel_url, expira a sessão na Stripe e cancela o pedido na hora', async () => {
    const { service, expired } = setup('AWAITING_PAYMENT');

    const order = await service.cancel('order-1', 'buyer');

    expect(expired).toEqual(['cs_1']);
    expect(order).toMatchObject({ status: 'CANCELED', cancelReason: 'pagamento não concluído' });
  });

  it('CA3: pedido já pago volta como está, sem expirar nada', async () => {
    const { service, expired } = setup('PAID');

    const order = await service.cancel('order-1', 'buyer');

    expect([order.status, expired]).toEqual(['PAID', []]);
  });

  it('R19: se a Stripe recusa expirar (ex.: acabou de pagar), não cancela e registra no log', async () => {
    const { service, warnings } = setup('AWAITING_PAYMENT', true);

    const order = await service.cancel('order-1', 'buyer');

    expect(order.status).toBe('AWAITING_PAYMENT');
    expect(warnings).toEqual(['A Stripe não expirou a sessão do pedido']);
  });

  it('R14: o pedido de outra pessoa responde ORDER_NOT_FOUND', async () => {
    await expect(
      setup('AWAITING_PAYMENT').service.cancel('order-1', 'outra'),
    ).rejects.toMatchObject({
      statusCode: 404,
      code: 'ORDER_NOT_FOUND',
    });
  });

  it('CA11: pedido sem sessão aberta na Stripe é cancelado sem chamar a Stripe', async () => {
    const { service, expired } = setup('AWAITING_PAYMENT', false, null);

    const order = await service.cancel('order-1', 'buyer');

    expect(expired).toEqual([]);
    expect(order).toMatchObject({ status: 'CANCELED' });
  });
});
