import { describe, expect, it } from 'vitest';

import { orderShippedMail } from './order-shipped.mail';

describe('orderShippedMail (CCD109, R7)', () => {
  const mail = orderShippedMail({
    to: 'ana@cromocard.dev',
    name: 'Ana <Beatriz>',
    cardName: 'Charizard VMAX',
    orderCode: '#PED-00042',
    shippingMethod: 'Correios SEDEX',
    trackingCode: 'AA123456789BR',
    trackingUrl: 'https://www.melhorrastreio.com.br/rastreio/AA123456789BR',
    link: 'https://cromocard.dev/pedidos/1',
  });

  it('CA3: avisa o comprador com o pedido, o código e o link de rastreio', () => {
    expect(mail.to).toBe('ana@cromocard.dev');
    expect(mail.subject).toBe('Seu pedido foi enviado — Charizard VMAX');
    expect(mail.text).toContain('Pedido #PED-00042 • Charizard VMAX');
    expect(mail.text).toContain('Código de rastreio: AA123456789BR (Correios SEDEX)');
    expect(mail.text).toContain('https://www.melhorrastreio.com.br/rastreio/AA123456789BR');
  });

  it('CA26: sem rastreio, avisa que o código chega na postagem e não mostra o link', () => {
    const withoutTracking = orderShippedMail({
      to: 'ana@cromocard.dev',
      name: 'Ana',
      cardName: 'Charizard VMAX',
      orderCode: '#PED-00042',
      shippingMethod: 'Correios SEDEX',
      trackingCode: null,
      trackingUrl: null,
      link: 'https://cromocard.dev/pedidos/1',
    });

    expect(withoutTracking.text).toContain('o código de rastreio chega quando a carta for postada');
    expect(withoutTracking.text).not.toContain('Acompanhe a entrega');
    expect(withoutTracking.html).not.toContain('Acompanhar a entrega');
    expect(withoutTracking.html).toContain('https://cromocard.dev/pedidos/1');
  });

  it('escapa o HTML do nome', () => {
    expect(mail.html).toContain('Ana &#60;Beatriz&#62;');
    expect(mail.html).not.toContain('<Beatriz>');
  });
});
