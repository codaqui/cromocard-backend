import { describe, expect, it } from 'vitest';

import { isShipmentLate, shipByOf } from './order-deadlines';

const paidAt = new Date('2026-11-19T13:00:00Z');
const hoursAfterPayment = (hours: number) => new Date(paidAt.getTime() + hours * 60 * 60 * 1000);

describe('prazo de envio (CCD109, R3, R10, R18)', () => {
  it('CA18: o prazo termina 48 h depois do pagamento', () => {
    expect(shipByOf(paidAt)).toEqual(new Date('2026-11-21T13:00:00Z'));
  });

  it('CA6: o pedido pago há 3 dias sem etiqueta está atrasado', () => {
    expect(isShipmentLate({ status: 'PAID', paidAt }, hoursAfterPayment(72))).toBe(true);
  });

  it('CA27: o pedido ainda Pago com uma etiqueta paga e não gerada também está atrasado', () => {
    const withPaidLabel = { status: 'PAID' as const, paidAt, shippingLabelId: 'fake-paga' };

    expect(isShipmentLate(withPaidLabel, hoursAfterPayment(72))).toBe(true);
  });

  it.each([
    ['ainda no prazo', { status: 'PAID' as const, paidAt }, 47],
    ['já enviado', { status: 'SHIPPED' as const, paidAt }, 72],
    ['sem data de pagamento', { status: 'PAID' as const, paidAt: null }, 72],
  ])('não está atrasado %s', (_case, order, hours) => {
    expect(isShipmentLate(order, hoursAfterPayment(hours))).toBe(false);
  });
});
