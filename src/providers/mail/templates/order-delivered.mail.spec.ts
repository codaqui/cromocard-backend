import { describe, expect, it } from 'vitest';

import { type OrderDeliveredMailData, orderDeliveredMail } from './order-delivered.mail';

const data: OrderDeliveredMailData = {
  to: 'ana@cromocard.dev',
  name: 'Ana <Beatriz>',
  cardName: 'Lionel Messi',
  orderCode: '#PED-00001',
  releaseAt: new Date('2026-11-28T02:30:00Z'),
  link: 'https://cromocard.dev/pedidos/1',
};

describe('orderDeliveredMail (CCD110, R3)', () => {
  it('CA1: avisa o comprador da entrega e pede a confirmação do recebimento', () => {
    const mail = orderDeliveredMail(data);

    expect(mail.to).toBe('ana@cromocard.dev');
    expect(mail.subject).toBe(
      'Sua carta Lionel Messi foi entregue — confira e confirme o recebimento',
    );
    expect(mail.text).toContain('Pedido #PED-00001 • Lionel Messi');
    expect(mail.text).toContain('Veja o pedido: https://cromocard.dev/pedidos/1');
  });

  it('CA1: traz a data da liberação, só com o dia, no fuso de Brasília', () => {
    const mail = orderDeliveredMail(data);

    expect(mail.text).toContain('o valor é liberado ao vendedor em 27/11/2026.');
    expect(mail.html).toContain('em 27/11/2026.');
  });

  it('sai sem a data da liberação quando ela está suspensa pelo problema relatado', () => {
    const mail = orderDeliveredMail({ ...data, releaseAt: null });

    expect(mail.text).not.toContain('liberado ao vendedor');
    expect(mail.text).toContain('confirme o recebimento.');
  });

  it('escapa o HTML do nome e da carta', () => {
    const mail = orderDeliveredMail({ ...data, cardName: 'Messi & <Cia>' });

    expect(mail.html).toContain('Ana &#60;Beatriz&#62;');
    expect(mail.html).toContain('Messi &#38; &#60;Cia&#62;');
    expect(mail.html).not.toContain('<Beatriz>');
  });
});
