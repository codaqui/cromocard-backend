import type { MailMessage } from '@/providers/mail/mail.provider';

import { escapeHtml } from './escape-html';

export interface PaymentReleasedMailData {
  to: string;
  name: string;
  cardName: string;
  orderCode: string;
  itemsAmount: string;
  platformFee: string;
  netAmount: string;
  link: string;
}

const brl = (amount: string) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(amount));

function breakdownOf({ itemsAmount, platformFee, netAmount }: PaymentReleasedMailData): string[] {
  return [
    `Valor da carta: ${brl(itemsAmount)}`,
    `Taxa da CromoCard (5%): ${brl(platformFee)}`,
    `Você recebe: ${brl(netAmount)}`,
  ];
}

export function paymentReleasedMail(data: PaymentReleasedMailData): MailMessage {
  const summary = `Pedido ${data.orderCode} • ${data.cardName}`;
  const notice = 'O pagamento foi liberado e transferido para a sua conta de recebimento.';
  const breakdown = breakdownOf(data);
  const items = breakdown.map((line) => `<li>${escapeHtml(line)}</li>`).join('');
  return {
    to: data.to,
    subject: `Pagamento liberado — pedido ${data.orderCode}`,
    text: `Olá, ${data.name}!\n\n${summary}\n\n${notice}\n\n${breakdown.join('\n')}\n\nVeja seus pedidos: ${data.link}`,
    html: `<p>Olá, ${escapeHtml(data.name)}!</p><p><strong>${escapeHtml(summary)}</strong></p><p>${escapeHtml(notice)}</p><ul>${items}</ul><p><a href="${escapeHtml(data.link)}">Ver pedidos</a></p>`,
  };
}
