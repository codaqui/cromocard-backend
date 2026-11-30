import type { MailMessage } from '@/providers/mail/mail.provider';

import { escapeHtml } from './escape-html';

const TIME_ZONE = 'America/Sao_Paulo';

export interface OrderPaidSellerMailData {
  to: string;
  name: string;
  cardName: string;
  orderCode: string;
  itemsAmount: number;
  shipBy: Date;
  link: string;
}

const dayMonth = (date: Date) =>
  new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    timeZone: TIME_ZONE,
  }).format(date);

const brl = (value: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);

export function orderPaidSellerMail(data: OrderPaidSellerMailData): MailMessage {
  const deadline = dayMonth(data.shipBy);
  const summary = `Pedido ${data.orderCode} • ${data.cardName} • ${brl(data.itemsAmount)}`;
  const instruction = `O pagamento foi confirmado e está retido pela CromoCard até a entrega. Envie a carta até ${deadline} (2 dias).`;
  return {
    to: data.to,
    subject: `Você vendeu ${data.cardName} — envie até ${deadline}`,
    text: `Olá, ${data.name}!\n\n${summary}\n\n${instruction}\n\nVeja o pedido: ${data.link}`,
    html: `<p>Olá, ${escapeHtml(data.name)}!</p><p><strong>${escapeHtml(summary)}</strong></p><p>${escapeHtml(instruction)}</p><p><a href="${escapeHtml(data.link)}">Ver pedido</a></p>`,
  };
}
