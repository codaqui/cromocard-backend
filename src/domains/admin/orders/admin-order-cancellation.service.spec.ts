import { describe, expect, it, vi } from 'vitest';

import {
  InvalidOrderStatusError,
  OrderNotFoundError,
  PaymentChargeMissingError,
} from '@/domains/marketplace/orders/orders.errors';
import { OrderStatus, PaymentStatus } from '@/generated/prisma/enums';
import { FAKE_REJECTED_REFUND_CHARGE } from '@/providers/payment/fake.payment-provider';
import { PaymentProviderError } from '@/providers/payment/payment.errors';
import {
  FAKE_OFFLINE_LABEL_SUFFIX,
  FAKE_POSTED_LABEL_SUFFIX,
} from '@/providers/shipping/fake.shipping-provider';
import { ShippingProviderError } from '@/providers/shipping/shipping.errors';

import {
  CANCEL_STATUS_MESSAGE,
  CANCEL_TRANSACTION_TIMEOUT_MS,
} from './admin-order-cancellation.service';
import {
  ADMIN_ID,
  adminOrder,
  BUYER_ORDER_URL,
  cancellationServiceWith,
  LISTING_ID,
  NOW,
  ORDER_ID,
  SELLER_ORDERS_URL,
} from './admin-orders.doubles';
import { OrderAlreadyClosedError } from './admin-orders.errors';

const REASON = 'Carta chegou com a borda dobrada';
const request = { orderId: ORDER_ID, adminId: ADMIN_ID, reason: REASON };
const withPlainSpaces = (text = '') => text.replaceAll(' ', ' ');
const shipped = (shippingLabelId: string | null) =>
  adminOrder({ status: OrderStatus.SHIPPED, deliveredAt: null, shippingLabelId });

describe('AdminOrderCancellationService.cancel (CCD111)', () => {
  it('CA4: reembolsa o total pela cobrança do pedido e grava o pedido cancelado e o pagamento reembolsado', async () => {
    const { service, repository, payments } = cancellationServiceWith();

    const detail = await service.cancel(request);

    expect(payments.refundOf(ORDER_ID)).toMatchObject({
      chargeId: 'ch_fake_42',
      amountInCents: 178840,
    });
    expect(repository.find(ORDER_ID)).toMatchObject({
      status: OrderStatus.CANCELED,
      cancelReason: REASON,
      payment: { status: PaymentStatus.REFUNDED, refundedAt: NOW },
    });
    expect(detail).toMatchObject({
      status: OrderStatus.CANCELED,
      cancelReason: REASON,
      timeline: { canceledAt: NOW },
      statusDetail: { kind: 'REFUNDED' },
      actions: { canCancel: false, canRelease: false },
    });
  });

  it('CA4: registra ORDER_REFUNDED com o motivo, o reembolso e o valor', async () => {
    const { service, audit, payments } = cancellationServiceWith();

    await service.cancel(request);

    expect(audit.entries).toEqual([
      {
        adminId: ADMIN_ID,
        action: 'ORDER_REFUNDED',
        entityType: 'ORDER',
        entityId: ORDER_ID,
        reason: REASON,
        details: {
          refundId: payments.refundOf(ORDER_ID)?.id,
          amount: '1788.40',
          labelCanceled: false,
          restocked: false,
        },
      },
    ]);
  });

  it('CA4: avisa o comprador e o vendedor por e-mail, com o motivo, sem devolver o estoque do entregue', async () => {
    const { service, mail, listings } = cancellationServiceWith();

    await service.cancel(request);

    await vi.waitFor(() => expect(mail.sent).toHaveLength(2));
    expect(mail.sent.map(({ to, subject }) => [to, subject])).toEqual([
      ['carla@cromocard.dev', 'Pedido #PED-00042 cancelado e reembolsado'],
      ['elisa@cromocard.dev', 'Pedido #PED-00042 cancelado'],
    ]);
    expect(withPlainSpaces(mail.sent[0]?.text)).toContain('Você recebe de volta R$ 1.788,40');
    expect(mail.sent[0]?.text).toContain(BUYER_ORDER_URL(ORDER_ID));
    expect(mail.sent[1]?.text).toContain(SELLER_ORDERS_URL);
    expect(mail.sent.every(({ text }) => text.includes(`Motivo: ${REASON}`))).toBe(true);
    expect(listings.released).toEqual([]);
  });

  it('CA24: o pedido pago devolve a unidade ao estoque do anúncio', async () => {
    const { service, listings, audit } = cancellationServiceWith([
      adminOrder({ status: OrderStatus.PAID, shippingLabelId: null, deliveredAt: null }),
    ]);

    await service.cancel(request);

    expect(listings.released).toEqual([LISTING_ID]);
    expect(audit.entries[0]?.details).toMatchObject({ labelCanceled: false, restocked: true });
  });

  it('CA23: no enviado, cancela a etiqueta antes do reembolso e devolve a unidade ao estoque', async () => {
    const { service, shipping, payments, listings, audit } = cancellationServiceWith([
      shipped('fake-etiqueta-42'),
    ]);
    const calls: string[] = [];
    const cancelLabel = shipping.cancelLabel.bind(shipping);
    const refund = payments.refund.bind(payments);
    vi.spyOn(shipping, 'cancelLabel').mockImplementation((id) => {
      calls.push(`etiqueta ${id}`);
      return cancelLabel(id);
    });
    vi.spyOn(payments, 'refund').mockImplementation((input) => {
      calls.push('reembolso');
      return refund(input);
    });

    await service.cancel(request);

    expect(calls).toEqual(['etiqueta fake-etiqueta-42', 'reembolso']);
    expect(listings.released).toEqual([LISTING_ID]);
    expect(audit.entries[0]?.details).toMatchObject({ labelCanceled: true, restocked: true });
  });

  it('CA23: no enviado já postado, só reembolsa e não devolve o estoque', async () => {
    const { service, repository, payments, listings, audit } = cancellationServiceWith([
      shipped(`fake-etiqueta-42${FAKE_POSTED_LABEL_SUFFIX}`),
    ]);

    await service.cancel(request);

    expect(payments.refunds).toHaveLength(1);
    expect(repository.find(ORDER_ID).status).toBe(OrderStatus.CANCELED);
    expect(listings.released).toEqual([]);
    expect(audit.entries[0]?.details).toMatchObject({ labelCanceled: false, restocked: false });
  });

  it('o enviado sem etiqueta registrada só reembolsa, sem chamar o Melhor Envio', async () => {
    const { service, shipping, payments, listings } = cancellationServiceWith([shipped(null)]);
    const cancelLabel = vi.spyOn(shipping, 'cancelLabel');

    await service.cancel(request);

    expect(cancelLabel).not.toHaveBeenCalled();
    expect(payments.refunds).toHaveLength(1);
    expect(listings.released).toEqual([]);
  });

  it('CA23: com o Melhor Envio fora do ar, responde SHIPPING_PROVIDER_ERROR e nada muda', async () => {
    const { service, repository, payments, audit, mail } = cancellationServiceWith([
      shipped(`fake-etiqueta-42${FAKE_OFFLINE_LABEL_SUFFIX}`),
    ]);

    await expect(service.cancel(request)).rejects.toBeInstanceOf(ShippingProviderError);

    expect(payments.refunds).toEqual([]);
    expect(repository.find(ORDER_ID).status).toBe(OrderStatus.SHIPPED);
    expect(audit.entries).toEqual([]);
    expect(mail.sent).toEqual([]);
  });

  it('CA11: com a Stripe recusando o reembolso, responde PAYMENT_PROVIDER_ERROR e nada muda', async () => {
    const { service, repository, listings, audit, mail } = cancellationServiceWith([
      adminOrder({
        status: OrderStatus.PAID,
        payment: {
          status: PaymentStatus.APPROVED,
          chargeId: FAKE_REJECTED_REFUND_CHARGE,
          refundedAt: null,
        },
      }),
    ]);

    await expect(service.cancel(request)).rejects.toBeInstanceOf(PaymentProviderError);

    expect(repository.find(ORDER_ID)).toMatchObject({
      status: OrderStatus.PAID,
      cancelReason: null,
      payment: { status: PaymentStatus.APPROVED, refundedAt: null },
    });
    expect(listings.released).toEqual([]);
    expect(audit.entries).toEqual([]);
    expect(mail.sent).toEqual([]);
  });

  it.each([OrderStatus.COMPLETED, OrderStatus.CANCELED])(
    'CA8: o pedido %s responde ORDER_ALREADY_CLOSED, sem reembolsar',
    async (status) => {
      const { service, payments } = cancellationServiceWith([adminOrder({ status })]);

      await expect(service.cancel(request)).rejects.toBeInstanceOf(OrderAlreadyClosedError);
      expect(payments.refunds).toEqual([]);
    },
  );

  it('CA8: o aguardando pagamento responde INVALID_ORDER_STATUS com a mensagem do admin', async () => {
    const { service, payments } = cancellationServiceWith([
      adminOrder({ status: OrderStatus.AWAITING_PAYMENT }),
    ]);

    const error = await service.cancel(request).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(InvalidOrderStatusError);
    expect(error).toMatchObject({ statusCode: 422, message: CANCEL_STATUS_MESSAGE });
    expect(payments.refunds).toEqual([]);
  });

  it.each([
    ['sem charge_id', { status: PaymentStatus.APPROVED, chargeId: null, refundedAt: null }],
    ['sem pagamento', null],
  ])('R9: o pedido %s responde PAYMENT_CHARGE_MISSING, sem reembolsar', async (_case, payment) => {
    const { service, payments, repository } = cancellationServiceWith([adminOrder({ payment })]);

    await expect(service.cancel(request)).rejects.toBeInstanceOf(PaymentChargeMissingError);
    expect(payments.refunds).toEqual([]);
    expect(repository.find(ORDER_ID).status).toBe(OrderStatus.DELIVERED);
  });

  it('responde ORDER_NOT_FOUND ao pedido que não existe', async () => {
    const { service } = cancellationServiceWith([]);

    await expect(service.cancel(request)).rejects.toBeInstanceOf(OrderNotFoundError);
  });

  it('R20: trava o pedido com o tempo-limite das 3 chamadas à Stripe e das 3 ao Melhor Envio', async () => {
    const { service, repository } = cancellationServiceWith();

    await service.cancel(request);

    expect(repository.timeouts).toEqual([CANCEL_TRANSACTION_TIMEOUT_MS]);
    expect(CANCEL_TRANSACTION_TIMEOUT_MS).toBe(60_000);
  });

  it('R20: uma falha depois do reembolso desfaz a gravação e não manda e-mail', async () => {
    const { service, repository, audit, mail } = cancellationServiceWith();
    vi.spyOn(audit, 'record').mockRejectedValue(new Error('banco caiu'));

    await expect(service.cancel(request)).rejects.toThrow('banco caiu');

    expect(repository.find(ORDER_ID)).toMatchObject({
      status: OrderStatus.DELIVERED,
      payment: { status: PaymentStatus.APPROVED },
    });
    expect(mail.sent).toEqual([]);
  });

  it('R20: se o banco falhar depois do reembolso, a nova tentativa fecha o cancelamento sem reembolsar duas vezes', async () => {
    const { service, repository, payments, audit } = cancellationServiceWith();
    vi.spyOn(repository, 'markCanceled').mockRejectedValueOnce(new Error('banco caiu'));

    await expect(service.cancel(request)).rejects.toThrow('banco caiu');
    expect(repository.find(ORDER_ID).status).toBe(OrderStatus.DELIVERED);

    await service.cancel(request);

    expect(repository.find(ORDER_ID)).toMatchObject({ status: OrderStatus.CANCELED });
    expect(payments.refunds).toHaveLength(1);
    expect(audit.entries).toHaveLength(1);
  });

  it('a falha no e-mail vai para o log e não desfaz o cancelamento', async () => {
    const { service, repository, mail, logger } = cancellationServiceWith();
    vi.spyOn(mail, 'send').mockRejectedValue(new Error('SMTP fora do ar'));

    await service.cancel(request);

    await vi.waitFor(() =>
      expect(logger.entries.filter(({ level }) => level === 'error')).toHaveLength(2),
    );
    expect(repository.find(ORDER_ID).status).toBe(OrderStatus.CANCELED);
  });

  it('CA25: dois cancelamentos simultâneos reembolsam uma vez, e o segundo recebe ORDER_ALREADY_CLOSED', async () => {
    const { service, payments, audit, mail } = cancellationServiceWith();
    const refund = vi.spyOn(payments, 'refund');

    const results = await Promise.allSettled([service.cancel(request), service.cancel(request)]);

    expect(results.map(({ status }) => status)).toEqual(['fulfilled', 'rejected']);
    expect((results[1] as PromiseRejectedResult).reason).toBeInstanceOf(OrderAlreadyClosedError);
    expect(refund).toHaveBeenCalledTimes(1);
    expect(audit.entries).toHaveLength(1);
    await vi.waitFor(() => expect(mail.sent).toHaveLength(2));
  });
});
