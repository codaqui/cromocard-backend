import { describe, expect, it } from 'vitest';

import { hoursLeftOf, isShipmentLate, shipByOf } from './order-deadlines';

const paidAt = new Date('2026-11-19T13:00:00Z');
const hoursAfterPayment = (hours: number) => new Date(paidAt.getTime() + hours * 60 * 60 * 1000);

describe('prazo de envio (CCD109, R3, R10, R18)', () => {
  it('CA18: o prazo termina 48 h depois do pagamento', () => {
    expect(shipByOf(paidAt)).toEqual(new Date('2026-11-21T13:00:00Z'));
  });

  it('CA1: logo depois do pagamento, faltam 47 h inteiras', () => {
    expect(hoursLeftOf(shipByOf(paidAt), hoursAfterPayment(0.5))).toBe(47);
  });

  it('não mostra horas negativas depois do prazo', () => {
    expect(hoursLeftOf(shipByOf(paidAt), hoursAfterPayment(60))).toBe(0);
  });

  it('CA6: o pedido pago há 3 dias sem etiqueta está atrasado', () => {
    expect(
      isShipmentLate({ status: 'PAID', paidAt, shippingLabelId: null }, hoursAfterPayment(72)),
    ).toBe(true);
  });

  it.each([
    ['ainda no prazo', { status: 'PAID' as const, paidAt, shippingLabelId: null }, 47],
    ['com a etiqueta', { status: 'PAID' as const, paidAt, shippingLabelId: 'ord-1' }, 72],
    ['já enviado', { status: 'SHIPPED' as const, paidAt, shippingLabelId: 'ord-1' }, 72],
    ['sem data de pagamento', { status: 'PAID' as const, paidAt: null, shippingLabelId: null }, 72],
  ])('não está atrasado %s', (_case, order, hours) => {
    expect(isShipmentLate(order, hoursAfterPayment(hours))).toBe(false);
  });
});
