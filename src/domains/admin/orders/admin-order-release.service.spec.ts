import { describe, expect, it, vi } from 'vitest';

import {
  InvalidOrderStatusError,
  OrderNotFoundError,
  PaymentChargeMissingError,
  SellerAccountNotReadyError,
} from '@/domains/marketplace/orders/orders.errors';
import { OrderStatus } from '@/generated/prisma/enums';
import { PaymentProviderError } from '@/providers/payment/payment.errors';

import { RELEASE_STATUS_MESSAGE } from './admin-order-release.service';
import {
  ADMIN_ID,
  adminOrder,
  adminOrdersWith,
  cancellationServiceWith,
  hoursAgo,
  NOW,
  ORDER_ID,
  releaseServiceWith,
} from './admin-orders.doubles';
import { OrderAlreadyClosedError } from './admin-orders.errors';

const request = { orderId: ORDER_ID, adminId: ADMIN_ID };

describe('AdminOrderReleaseService.release (CCD111)', () => {
  it('CA6: libera o pedido com o repasse falhado e devolve o detalhe concluído, sem ações', async () => {
    const { service, releases } = releaseServiceWith([
      adminOrder({ releaseFailedAt: hoursAgo(1) }),
    ]);

    const detail = await service.release(request);

    expect(releases.released.map(({ orderId }) => orderId)).toEqual([ORDER_ID]);
    expect(detail).toMatchObject({
      status: OrderStatus.COMPLETED,
      payment: { transferId: 'tr_fake_42', platformFee: '87.50', sellerNetAmount: '1662.50' },
      timeline: { releasedAt: NOW },
      statusDetail: { kind: 'RELEASED_ON', at: NOW },
      actions: { canCancel: false, canRelease: false },
    });
  });

  it('CA6: registra ORDER_PAYMENT_RELEASED com a transferência e os valores, sem motivo', async () => {
    const { service, audit } = releaseServiceWith();

    await service.release(request);

    expect(audit.entries).toEqual([
      {
        adminId: ADMIN_ID,
        action: 'ORDER_PAYMENT_RELEASED',
        entityType: 'ORDER',
        entityId: ORDER_ID,
        details: { transferId: 'tr_fake_42', platformFee: '87.50', netAmount: '1662.50' },
      },
    ]);
  });

  it('R11: a auditoria vai na mesma transação: se ela falhar, o pedido continua entregue', async () => {
    const { service, repository, audit } = releaseServiceWith();
    vi.spyOn(audit, 'record').mockRejectedValue(new Error('banco caiu'));

    await expect(service.release(request)).rejects.toThrow('banco caiu');

    expect(repository.find(ORDER_ID)).toMatchObject({
      status: OrderStatus.DELIVERED,
      stripeTransferId: null,
    });
  });

  it('CA22: o pedido com problema relatado é liberado, e o relato continua no detalhe', async () => {
    const problem = { problemDescription: 'Borda dobrada', problemReportedAt: hoursAgo(5) };
    const { service } = releaseServiceWith([adminOrder(problem)]);

    const detail = await service.release(request);

    expect(detail.status).toBe(OrderStatus.COMPLETED);
    expect(detail.problem).toEqual({ description: 'Borda dobrada', reportedAt: hoursAgo(5) });
    expect(detail.problemReported).toBe(false);
  });

  it.each([
    ['CA26', 'a conta Stripe do vendedor não pronta', new SellerAccountNotReadyError()],
    ['R11', 'o pagamento sem cobrança', new PaymentChargeMissingError()],
    ['CA27', 'a Stripe recusando a transferência', new PaymentProviderError()],
  ])('%s: com %s, devolve o erro do serviço, sem auditoria', async (_ca, _case, failure) => {
    const { service, repository, releases, audit } = releaseServiceWith();
    releases.failure = failure;

    await expect(service.release(request)).rejects.toBe(failure);

    expect(audit.entries).toEqual([]);
    expect(repository.find(ORDER_ID).status).toBe(OrderStatus.DELIVERED);
  });

  it.each([OrderStatus.COMPLETED, OrderStatus.CANCELED])(
    'CA8: o pedido %s responde ORDER_ALREADY_CLOSED, sem chamar a liberação',
    async (status) => {
      const { service, releases } = releaseServiceWith([adminOrder({ status })]);
      const release = vi.spyOn(releases, 'release');

      await expect(service.release(request)).rejects.toBeInstanceOf(OrderAlreadyClosedError);
      expect(release).not.toHaveBeenCalled();
    },
  );

  it.each([OrderStatus.AWAITING_PAYMENT, OrderStatus.PAID, OrderStatus.SHIPPED])(
    'CA8: o pedido %s responde INVALID_ORDER_STATUS com a mensagem do admin',
    async (status) => {
      const { service, releases } = releaseServiceWith([adminOrder({ status })]);
      const release = vi.spyOn(releases, 'release');

      const error = await service.release(request).catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(InvalidOrderStatusError);
      expect(error).toMatchObject({ message: RELEASE_STATUS_MESSAGE });
      expect(release).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['inexistente', []],
    ['excluído', [adminOrder({ deletedAt: hoursAgo(1) })]],
  ])('responde ORDER_NOT_FOUND ao pedido %s', async (_case, orders) => {
    const { service } = releaseServiceWith(orders);

    await expect(service.release(request)).rejects.toBeInstanceOf(OrderNotFoundError);
  });

  it('R20: o pedido que fechou enquanto esperava a trava responde ORDER_ALREADY_CLOSED', async () => {
    const { service, repository, releases } = releaseServiceWith();
    vi.spyOn(releases, 'release').mockImplementationOnce(() => {
      repository.find(ORDER_ID).status = OrderStatus.CANCELED;
      return Promise.reject(new InvalidOrderStatusError());
    });

    await expect(service.release(request)).rejects.toBeInstanceOf(OrderAlreadyClosedError);
  });

  it('o INVALID_ORDER_STATUS do pedido que continua entregue passa como veio do serviço', async () => {
    const { service, releases } = releaseServiceWith();
    const failure = new InvalidOrderStatusError();
    vi.spyOn(releases, 'release').mockRejectedValueOnce(failure);

    await expect(service.release(request)).rejects.toBe(failure);
  });

  it('CA25: cancelamento e "Liberar agora" simultâneos mudam o pedido uma vez só', async () => {
    const base = adminOrdersWith();
    const cancellation = cancellationServiceWith(undefined, base);
    const { service, releases } = releaseServiceWith(undefined, base);

    const [canceled, released] = await Promise.allSettled([
      cancellation.service.cancel({ ...request, reason: 'Comprador desistiu' }),
      service.release(request),
    ]);

    expect(canceled.status).toBe('fulfilled');
    expect((released as PromiseRejectedResult).reason).toBeInstanceOf(OrderAlreadyClosedError);
    expect(cancellation.payments.refunds).toHaveLength(1);
    expect(releases.released).toEqual([]);
    expect(base.repository.find(ORDER_ID).status).toBe(OrderStatus.CANCELED);
    expect(base.audit.entries.map(({ action }) => action)).toEqual(['ORDER_REFUNDED']);
  });
});
