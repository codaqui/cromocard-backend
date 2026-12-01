import { describe, expect, it } from 'vitest';

import { OrderStatus } from '@/generated/prisma/enums';

import { releaseOf } from './order-release';

const deliveredAt = new Date('2026-11-20T13:05:00Z');

describe('releaseOf', () => {
  it('CA4: entregue em 20/11 às 10:05 libera em 27/11, no mesmo horário, e permite confirmar', () => {
    expect(releaseOf({ status: OrderStatus.DELIVERED, deliveredAt }, 7)).toEqual({
      releaseAt: new Date('2026-11-27T13:05:00Z'),
      canConfirmReceipt: true,
    });
  });

  it('em homologação (0 dias), libera no momento da entrega', () => {
    expect(releaseOf({ status: OrderStatus.DELIVERED, deliveredAt }, 0).releaseAt).toEqual(
      deliveredAt,
    );
  });

  it.each([OrderStatus.COMPLETED, OrderStatus.SHIPPED, OrderStatus.CANCELED])(
    'CA4: %s não tem data de liberação nem botão de confirmar',
    (status) => {
      expect(releaseOf({ status, deliveredAt }, 7)).toEqual({
        releaseAt: null,
        canConfirmReceipt: false,
      });
    },
  );

  it('entregue sem a data da entrega não promete liberação', () => {
    expect(
      releaseOf({ status: OrderStatus.DELIVERED, deliveredAt: null }, 7).canConfirmReceipt,
    ).toBe(false);
  });
});
