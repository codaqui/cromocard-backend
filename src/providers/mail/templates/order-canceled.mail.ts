import type { MailMessage } from '@/providers/mail/mail.provider';

import { escapeHtml } from './escape-html';

export interface OrderCanceledMailData {
  to: string;
  name: string;
  cardName: string;
  orderCode: string;
  reason: string;
  link: string;
}

export interface OrderCanceledBuyerMailData extends OrderCanceledMailData {
  refundedAmount: string;
}

interface CanceledMailContent {
  subject: string;
  notice: string;
  linkText: string;
  linkLabel: string;
}

const brl = (amount: string) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(amount));

function canceledMail(data: OrderCanceledMailData, content: CanceledMailContent): MailMessage {
  const summary = `Pedido ${data.orderCode} • ${data.cardName}`;
  const reason = `Motivo: ${data.reason}`;
  const paragraphs = [summary, content.notice, reason].map(escapeHtml);
  return {
    to: data.to,
    subject: content.subject,
    text: `Olá, ${data.name}!\n\n${summary}\n\n${content.notice}\n\n${reason}\n\n${content.linkText}: ${data.link}`,
    html: `<p>Olá, ${escapeHtml(data.name)}!</p><p><strong>${paragraphs[0]}</strong></p><p>${paragraphs[1]}</p><p>${paragraphs[2]}</p><p><a href="${escapeHtml(data.link)}">${content.linkLabel}</a></p>`,
  };
}

export function orderCanceledBuyerMail(data: OrderCanceledBuyerMailData): MailMessage {
  return canceledMail(data, {
    subject: `Pedido ${data.orderCode} cancelado e reembolsado`,
    notice: `O pedido foi cancelado pela equipe da CromoCard. Você recebe de volta ${brl(data.refundedAmount)} (carta e frete) no cartão usado na compra.`,
    linkText: 'Veja o pedido',
    linkLabel: 'Ver pedido',
  });
}

export function orderCanceledSellerMail(data: OrderCanceledMailData): MailMessage {
  return canceledMail(data, {
    subject: `Pedido ${data.orderCode} cancelado`,
    notice:
      'O pedido foi cancelado pela equipe da CromoCard e o comprador foi reembolsado. Nada será transferido a você por este pedido.',
    linkText: 'Veja seus pedidos',
    linkLabel: 'Ver pedidos',
  });
}
