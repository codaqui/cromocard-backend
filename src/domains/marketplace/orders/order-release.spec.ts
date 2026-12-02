import { describe, expect, it } from 'vitest';

import { OrderStatus } from '@/generated/prisma/enums';

import {
  isReleaseDue,
  isReleasePending,
  type ReleasableOrder,
  releaseAtOf,
  releaseOf,
} from './order-release';

const deliveredAt = new Date('2026-11-20T13:05:00Z');
const reportedAt = new Date('2026-11-21T09:00:00Z');
const failedAt = new Date('2026-11-22T10:00:00Z');
const DAY = 24 * 60 * 60 * 1000;
const daysAfterDelivery = (days: number) => new Date(deliveredAt.getTime() + days * DAY);

const order = (overrides: Partial<ReleasableOrder> = {}): ReleasableOrder => ({
  status: OrderStatus.DELIVERED,
  deliveredAt,
  stripeTransferId: null,
  problemReportedAt: null,
  releaseFailedAt: null,
  ...overrides,
});

describe('releaseOf', () => {
  it('CA1: entregue em 20/11 às 10:05 libera em 27/11, no mesmo horário, e permite confirmar e relatar', () => {
    expect(releaseOf(order(), 7)).toEqual({
      releaseAt: new Date('2026-11-27T13:05:00Z'),
      canConfirmReceipt: true,
      canReportProblem: true,
    });
  });

  it('CA1: em homologação (0 dias), libera no momento da entrega', () => {
    expect(releaseOf(order(), 0).releaseAt).toEqual(deliveredAt);
    expect(releaseAtOf(deliveredAt, 0)).toEqual(deliveredAt);
  });

  it('CA15: o pedido enviado deixa relatar problema, mas ainda não confirmar', () => {
    expect(releaseOf(order({ status: OrderStatus.SHIPPED, deliveredAt: null }), 7)).toEqual({
      releaseAt: null,
      canConfirmReceipt: false,
      canReportProblem: true,
    });
  });

  it.each([OrderStatus.PAID, OrderStatus.COMPLETED, OrderStatus.CANCELED])(
    'CA19: %s não tem data de liberação, nem confirmar, nem relatar problema',
    (status) => {
      expect(releaseOf(order({ status }), 7)).toEqual({
        releaseAt: null,
        canConfirmReceipt: false,
        canReportProblem: false,
      });
    },
  );

  it('CA18: com problema relatado, suspende a liberação automática, ainda deixa confirmar e não deixa relatar de novo', () => {
    expect(releaseOf(order({ problemReportedAt: reportedAt }), 7)).toEqual({
      releaseAt: null,
      canConfirmReceipt: true,
      canReportProblem: false,
    });
  });

  it('R4: entregue já com a transferência não deixa confirmar nem relatar', () => {
    expect(releaseOf(order({ stripeTransferId: 'tr_1' }), 7)).toEqual({
      releaseAt: null,
      canConfirmReceipt: false,
      canReportProblem: false,
    });
  });

  it('entregue sem a data da entrega não promete liberação', () => {
    expect(releaseOf(order({ deliveredAt: null }), 7)).toMatchObject({
      releaseAt: null,
      canConfirmReceipt: false,
    });
  });
});

describe('isReleasePending', () => {
  it('CA9: o entregue com a falha do repasse registrada é repasse pendente', () => {
    expect(isReleasePending(order({ releaseFailedAt: failedAt }))).toBe(true);
  });

  it('CA18: com problema relatado não conta como repasse pendente', () => {
    expect(
      isReleasePending(order({ releaseFailedAt: failedAt, problemReportedAt: reportedAt })),
    ).toBe(false);
  });

  it('R10: sem falha registrada, ou já transferido, não é repasse pendente', () => {
    expect(isReleasePending(order())).toBe(false);
    expect(isReleasePending(order({ releaseFailedAt: failedAt, stripeTransferId: 'tr_1' }))).toBe(
      false,
    );
  });
});

describe('isReleaseDue', () => {
  it('CA7: vence 7 dias depois da entrega; com 6 dias, ainda não', () => {
    expect(isReleaseDue(order(), daysAfterDelivery(7), 7)).toBe(true);
    expect(isReleaseDue(order(), daysAfterDelivery(6), 7)).toBe(false);
  });

  it('CA7: com problema relatado, não vence mesmo com o prazo vencido', () => {
    expect(isReleaseDue(order({ problemReportedAt: reportedAt }), daysAfterDelivery(30), 7)).toBe(
      false,
    );
  });

  it('CA9: a falha registrada entra na nova tentativa antes do prazo', () => {
    expect(isReleaseDue(order({ releaseFailedAt: failedAt }), daysAfterDelivery(1), 7)).toBe(true);
  });

  it('CA8: cancelado ou já transferido não vence', () => {
    expect(isReleaseDue(order({ status: OrderStatus.CANCELED }), daysAfterDelivery(30), 7)).toBe(
      false,
    );
    expect(isReleaseDue(order({ stripeTransferId: 'tr_1' }), daysAfterDelivery(30), 7)).toBe(false);
  });
});
