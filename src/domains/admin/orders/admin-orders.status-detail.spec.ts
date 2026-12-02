import { describe, expect, it } from 'vitest';

import { OrderStatus, PaymentStatus } from '@/generated/prisma/enums';

import { adminOrder, hoursAgo, NOW, RELEASE_DAYS } from './admin-orders.doubles';
import {
  actionsOf,
  badgesOf,
  isClosed,
  statusDetailOf,
  type StatusSource,
} from './admin-orders.status-detail';

const DAY_IN_MS = 24 * 60 * 60 * 1000;
const context = { now: NOW, releaseDays: RELEASE_DAYS };
const order = (overrides: Partial<StatusSource>): StatusSource => ({
  ...adminOrder(),
  ...overrides,
});

const paid = (paidHoursAgo: number) =>
  order({
    status: OrderStatus.PAID,
    paidAt: hoursAgo(paidHoursAgo),
    shippingLabelId: null,
    shippedAt: null,
    deliveredAt: null,
  } as Partial<StatusSource>);

describe('statusDetailOf (CCD111, R16)', () => {
  it('CA21: o aguardando pagamento mostra a reserva até a criação + 30 min', () => {
    const awaiting = order({
      status: OrderStatus.AWAITING_PAYMENT,
      createdAt: new Date('2026-11-27T13:12:00Z'),
      paidAt: null,
    });

    expect(statusDetailOf(awaiting, context)).toEqual({
      kind: 'RESERVED_UNTIL',
      at: new Date('2026-11-27T13:42:00Z'),
    });
  });

  it('CA1: o pago há 3 dias sem etiqueta mostra "Sem etiqueta há 3 dias" e o selo Atrasado', () => {
    const late = paid(74);

    expect(statusDetailOf(late, context)).toEqual({ kind: 'NO_LABEL_FOR', days: 3 });
    expect(badgesOf(late, NOW).late).toBe(true);
  });

  it('CA21: o pago no prazo mostra o prazo de envio de 48 h, sem o selo Atrasado', () => {
    const onTime = paid(30);

    expect(statusDetailOf(onTime, context)).toEqual({
      kind: 'SHIP_BY',
      at: new Date(hoursAgo(30).getTime() + 2 * DAY_IN_MS),
    });
    expect(badgesOf(onTime, NOW).late).toBe(false);
  });

  it('o pago sem data de pagamento fica sem linha de apoio', () => {
    expect(statusDetailOf(order({ status: OrderStatus.PAID, paidAt: null }), context)).toBeNull();
  });

  it('CA21: o enviado mostra o serviço do frete', () => {
    const shipped = order({ status: OrderStatus.SHIPPED, shippingMethod: 'Correios PAC' });

    expect(statusDetailOf(shipped, context)).toEqual({
      kind: 'SHIPPED_VIA',
      service: 'Correios PAC',
    });
  });

  it('CA21: o entregue mostra a liberação automática N dias depois da entrega', () => {
    expect(statusDetailOf(order({}), context)).toEqual({
      kind: 'RELEASES_ON',
      at: new Date(hoursAgo(20).getTime() + RELEASE_DAYS * DAY_IN_MS),
    });
  });

  it('CA21: o entregue com o repasse falhado mostra "Falha na Stripe" e o selo Repasse pendente', () => {
    const failed = order({ releaseFailedAt: hoursAgo(1) });

    expect(statusDetailOf(failed, context)).toEqual({ kind: 'TRANSFER_FAILED' });
    expect(badgesOf(failed, NOW)).toEqual({
      late: false,
      releasePending: true,
      problemReported: false,
    });
  });

  it('CA22: o entregue com problema relatado ganha o selo, sem liberação prevista nem repasse pendente', () => {
    const reported = order({ problemReportedAt: hoursAgo(5), releaseFailedAt: hoursAgo(1) });

    expect(statusDetailOf(reported, context)).toBeNull();
    expect(badgesOf(reported, NOW)).toEqual({
      late: false,
      releasePending: false,
      problemReported: true,
    });
  });

  it('CA22: o enviado com problema relatado também ganha o selo', () => {
    const shipped = order({ status: OrderStatus.SHIPPED, problemReportedAt: hoursAgo(5) });

    expect(badgesOf(shipped, NOW).problemReported).toBe(true);
  });

  it('CA22: o relato de um pedido encerrado fica como histórico, sem o selo', () => {
    const completed = order({ status: OrderStatus.COMPLETED, problemReportedAt: hoursAgo(5) });

    expect(badgesOf(completed, NOW).problemReported).toBe(false);
  });

  it('CA21: o concluído mostra a data da liberação, e sem ela fica sem linha de apoio', () => {
    const released = order({ status: OrderStatus.COMPLETED, releasedAt: hoursAgo(3) });

    expect(statusDetailOf(released, context)).toEqual({ kind: 'RELEASED_ON', at: hoursAgo(3) });
    expect(statusDetailOf(order({ status: OrderStatus.COMPLETED }), context)).toBeNull();
  });

  it.each([
    [PaymentStatus.REFUNDED, { kind: 'REFUNDED' }],
    [PaymentStatus.REJECTED, null],
  ])('CA21: o cancelado com o pagamento %s mostra %o', (status, expected) => {
    const canceled = order({ status: OrderStatus.CANCELED, payment: { status } });

    expect(statusDetailOf(canceled, context)).toEqual(expected);
  });

  it('o cancelado sem pagamento fica sem linha de apoio', () => {
    expect(
      statusDetailOf(order({ status: OrderStatus.CANCELED, payment: null }), context),
    ).toBeNull();
  });
});

describe('actionsOf e isClosed (CCD111, R8, R11, R12)', () => {
  it.each([
    [OrderStatus.PAID, { canCancel: true, canRelease: false }],
    [OrderStatus.SHIPPED, { canCancel: true, canRelease: false }],
    [OrderStatus.DELIVERED, { canCancel: true, canRelease: true }],
    [OrderStatus.COMPLETED, { canCancel: false, canRelease: false }],
    [OrderStatus.CANCELED, { canCancel: false, canRelease: false }],
    [OrderStatus.AWAITING_PAYMENT, { canCancel: false, canRelease: false }],
  ])('CA7 e CA8: o pedido %s oferece %o', (status, expected) => {
    expect(actionsOf(status)).toEqual(expected);
  });

  it('CA8: só o concluído e o cancelado estão encerrados', () => {
    const closed = Object.values(OrderStatus).filter(isClosed);

    expect(closed).toEqual([OrderStatus.COMPLETED, OrderStatus.CANCELED]);
  });
});
