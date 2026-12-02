import { describe, expect, it } from 'vitest';

import { type PaymentReleasedMailData, paymentReleasedMail } from './payment-released.mail';

const data: PaymentReleasedMailData = {
  to: 'tiago@cromocard.dev',
  name: 'Tiago <Trocas>',
  cardName: 'Lionel Messi',
  orderCode: '#PED-00001',
  itemsAmount: '1750.00',
  platformFee: '87.50',
  netAmount: '1662.50',
  link: 'https://cromocard.dev/vendedor/pedidos',
};

const withPlainSpaces = (text: string) => text.replaceAll(' ', ' ');

describe('paymentReleasedMail (CCD110, R20)', () => {
  const mail = paymentReleasedMail(data);

  it('CA4: o assunto diz que o pagamento do pedido foi liberado', () => {
    expect(mail.to).toBe('tiago@cromocard.dev');
    expect(mail.subject).toBe('Pagamento liberado — pedido #PED-00001');
  });

  it('CA4: traz a carta, o valor, a taxa de 5%, o líquido e o link dos pedidos', () => {
    const text = withPlainSpaces(mail.text);

    expect(text).toContain('Pedido #PED-00001 • Lionel Messi');
    expect(text).toContain('Valor da carta: R$ 1.750,00');
    expect(text).toContain('Taxa da CromoCard (5%): R$ 87,50');
    expect(text).toContain('Você recebe: R$ 1.662,50');
    expect(text).toContain('https://cromocard.dev/vendedor/pedidos');
    expect(withPlainSpaces(mail.html)).toContain('<li>Você recebe: R$ 1.662,50</li>');
  });

  it('escapa o HTML do nome', () => {
    expect(mail.html).toContain('Tiago &#60;Trocas&#62;');
    expect(mail.html).not.toContain('<Trocas>');
  });
});
