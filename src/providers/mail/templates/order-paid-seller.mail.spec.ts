import { describe, expect, it } from 'vitest';

import { orderPaidSellerMail } from './order-paid-seller.mail';

const mail = orderPaidSellerMail({
  to: 'tiago@cromocard.dev',
  name: 'Tiago <Trocas>',
  cardName: 'Lionel Messi',
  orderCode: '#PED-00001',
  itemsAmount: 1750,
  shipBy: new Date('2026-11-30T02:00:00Z'),
  link: 'https://web/pedidos/1',
});

describe('orderPaidSellerMail', () => {
  it('CA28: o assunto diz a carta vendida e o prazo de envio no fuso de São Paulo', () => {
    expect(mail.subject).toBe('Você vendeu Lionel Messi — envie até 29/11');
  });

  it('CA28: o corpo traz o número do pedido, o valor da carta e o link', () => {
    expect(mail.text).toContain('Pedido #PED-00001 • Lionel Messi • R$ 1.750,00');
    expect(mail.text).toContain('https://web/pedidos/1');
    expect(mail.html).toContain('Tiago &#60;Trocas&#62;');
  });
});
