import { describe, expect, it } from 'vitest';

import { orderCanceledBuyerMail, orderCanceledSellerMail } from './order-canceled.mail';

const order = {
  cardName: 'Lionel Messi',
  orderCode: '#PED-00042',
  reason: 'Carta chegou com a borda <dobrada>',
};

const withPlainSpaces = (text: string) => text.replaceAll('\u00a0', ' ');

describe('orderCanceledBuyerMail (CCD111, R9)', () => {
  const mail = orderCanceledBuyerMail({
    ...order,
    to: 'ana@cromocard.dev',
    name: 'Ana <Beatriz>',
    refundedAmount: '1788.40',
    link: 'https://cromocard.dev/pedidos/pedido-1',
  });

  it('CA4: avisa o comprador que o pedido foi cancelado e reembolsado', () => {
    expect(mail.to).toBe('ana@cromocard.dev');
    expect(mail.subject).toBe('Pedido #PED-00042 cancelado e reembolsado');
  });

  it('CA4: traz a carta, o valor total reembolsado no cartão, o motivo e o link do pedido', () => {
    const text = withPlainSpaces(mail.text);

    expect(text).toContain('Pedido #PED-00042 • Lionel Messi');
    expect(text).toContain(
      'Você recebe de volta R$ 1.788,40 (carta e frete) no cartão usado na compra.',
    );
    expect(text).toContain('Motivo: Carta chegou com a borda <dobrada>');
    expect(text).toContain('Veja o pedido: https://cromocard.dev/pedidos/pedido-1');
    expect(mail.html).toContain('<a href="https://cromocard.dev/pedidos/pedido-1">Ver pedido</a>');
  });

  it('escapa o HTML do nome e do motivo', () => {
    expect(mail.html).toContain('Ana &#60;Beatriz&#62;');
    expect(mail.html).toContain('Motivo: Carta chegou com a borda &#60;dobrada&#62;');
    expect(mail.html).not.toContain('<dobrada>');
  });
});

describe('orderCanceledSellerMail (CCD111, R9)', () => {
  const mail = orderCanceledSellerMail({
    ...order,
    to: 'elisa@cromocard.dev',
    name: 'Elisa',
    link: 'https://cromocard.dev/vendedor/pedidos',
  });

  it('CA4: avisa o vendedor do cancelamento, com o motivo, sem repasse, e o link dos pedidos', () => {
    expect(mail.to).toBe('elisa@cromocard.dev');
    expect(mail.subject).toBe('Pedido #PED-00042 cancelado');
    expect(mail.text).toContain('Pedido #PED-00042 • Lionel Messi');
    expect(mail.text).toContain('Nada será transferido a você por este pedido.');
    expect(mail.text).toContain('Motivo: Carta chegou com a borda <dobrada>');
    expect(mail.text).toContain('Veja seus pedidos: https://cromocard.dev/vendedor/pedidos');
    expect(mail.text).not.toContain('R$');
  });
});
