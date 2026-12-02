import { describe, expect, it, vi } from 'vitest';

import { OrderStatus } from '@/generated/prisma/enums';

import { BuyerOrderActionsService } from './buyer-order-actions.service';
import {
  buyerOrdersServiceWith,
  deliveredMessi,
  type StoredBuyerOrder,
} from './buyer-orders.doubles';
import {
  InvalidOrderStatusError,
  OrderNotFoundError,
  ProblemAlreadyReportedError,
} from './orders.errors';

const NOW = new Date('2026-11-23T14:00:00Z');
const RELEASED_AT = new Date('2026-11-23T14:00:05Z');

function actionsWith(order: StoredBuyerOrder = deliveredMessi()) {
  const { service: orders, repository } = buyerOrdersServiceWith([order]);
  const releases = {
    release: vi.fn((orderId: string) => {
      const stored = repository.orders.find(({ id }) => id === orderId);
      Object.assign(stored ?? {}, {
        status: OrderStatus.COMPLETED,
        stripeTransferId: 'tr_1',
        releasedAt: RELEASED_AT,
      });
      return Promise.resolve();
    }),
  };
  const service = new BuyerOrderActionsService({ orders, repository, releases, now: () => NOW });
  return { service, repository, releases };
}

describe('BuyerOrderActionsService.confirmReceipt', () => {
  it('CA11: o comprador confirma, o pagamento é liberado e recebe o detalhe atualizado', async () => {
    const { service, releases } = actionsWith();

    const detail = await service.confirmReceipt('messi', 'ana');

    expect(releases.release).toHaveBeenCalledWith('messi');
    expect(detail).toMatchObject({
      status: OrderStatus.COMPLETED,
      timeline: { releasedAt: RELEASED_AT },
      releaseAt: null,
      canConfirmReceipt: false,
      canReportProblem: false,
    });
  });

  it('CA11: o pedido de outro comprador responde 404 sem liberar nada', async () => {
    const { service, releases } = actionsWith();

    await expect(service.confirmReceipt('messi', 'bruno')).rejects.toBeInstanceOf(
      OrderNotFoundError,
    );
    expect(releases.release).not.toHaveBeenCalled();
  });

  it('CA10: o erro da liberação chega ao comprador e o pedido continua como estava', async () => {
    const { service, releases, repository } = actionsWith(
      deliveredMessi({ status: OrderStatus.SHIPPED }),
    );
    releases.release.mockRejectedValueOnce(new InvalidOrderStatusError());

    await expect(service.confirmReceipt('messi', 'ana')).rejects.toBeInstanceOf(
      InvalidOrderStatusError,
    );
    expect(repository.orders[0]?.status).toBe(OrderStatus.SHIPPED);
  });
});

describe('BuyerOrderActionsService.reportProblem', () => {
  it('CA17: grava a descrição e a data do relato e devolve o detalhe sem o link de relatar', async () => {
    const { service, repository } = actionsWith();

    const detail = await service.reportProblem('messi', 'ana', 'A carta chegou dobrada.');

    expect(repository.orders[0]).toMatchObject({
      problemDescription: 'A carta chegou dobrada.',
      problemReportedAt: NOW,
    });
    expect(detail).toMatchObject({
      status: OrderStatus.DELIVERED,
      problemReportedAt: NOW,
      canReportProblem: false,
      canConfirmReceipt: true,
      releaseAt: null,
    });
    expect(detail).not.toHaveProperty('problemDescription');
  });

  it('CA15: o pedido enviado também aceita o relato', async () => {
    const { service } = actionsWith(deliveredMessi({ status: OrderStatus.SHIPPED }));

    const detail = await service.reportProblem('messi', 'ana', 'Não chegou.');

    expect(detail.problemReportedAt).toEqual(NOW);
  });

  it('CA18: o segundo relato responde PROBLEM_ALREADY_REPORTED e a descrição não muda', async () => {
    const { service, repository } = actionsWith();
    await service.reportProblem('messi', 'ana', 'A carta chegou dobrada.');

    await expect(service.reportProblem('messi', 'ana', 'Outra coisa.')).rejects.toBeInstanceOf(
      ProblemAlreadyReportedError,
    );
    expect(repository.orders[0]?.problemDescription).toBe('A carta chegou dobrada.');
  });

  it.each([
    ['PAID', { status: OrderStatus.PAID }],
    ['COMPLETED', { status: OrderStatus.COMPLETED }],
    ['CANCELED', { status: OrderStatus.CANCELED }],
    ['entregue já transferido', { stripeTransferId: 'tr_1' }],
  ])('CA19: o pedido %s responde INVALID_ORDER_STATUS', async (_case, overrides) => {
    const { service, repository } = actionsWith(deliveredMessi(overrides));

    const refused = service.reportProblem('messi', 'ana', 'Problema.');

    await expect(refused).rejects.toBeInstanceOf(InvalidOrderStatusError);
    await expect(refused).rejects.toMatchObject({
      message: 'Não é possível relatar problema neste pedido.',
    });
    expect(repository.orders[0]?.problemReportedAt).toBeNull();
  });

  it('CA11: o pedido de outro comprador responde 404 e nada é gravado', async () => {
    const { service, repository } = actionsWith();

    await expect(service.reportProblem('messi', 'bruno', 'Problema.')).rejects.toBeInstanceOf(
      OrderNotFoundError,
    );
    expect(repository.orders[0]?.problemReportedAt).toBeNull();
  });
});
