import type { MailMessage } from '@/providers/mail/mail.provider';

import { escapeHtml } from './escape-html';

export interface OrderShippedMailData {
  to: string;
  name: string;
  cardName: string;
  orderCode: string;
  shippingMethod: string;
  trackingCode: string;
  trackingUrl: string;
  link: string;
}

export function orderShippedMail(data: OrderShippedMailData): MailMessage {
  const summary = `Pedido ${data.orderCode} • ${data.cardName}`;
  const tracking = `Código de rastreio: ${data.trackingCode} (${data.shippingMethod})`;
  return {
    to: data.to,
    subject: `Seu pedido foi enviado — ${data.cardName}`,
    text: `Olá, ${data.name}!\n\n${summary}\n\nO vendedor gerou a etiqueta e vai postar a carta. ${tracking}.\n\nAcompanhe a entrega: ${data.trackingUrl}\n\nVeja o pedido: ${data.link}`,
    html: `<p>Olá, ${escapeHtml(data.name)}!</p><p><strong>${escapeHtml(summary)}</strong></p><p>O vendedor gerou a etiqueta e vai postar a carta. ${escapeHtml(tracking)}.</p><p><a href="${escapeHtml(data.trackingUrl)}">Acompanhar a entrega</a> · <a href="${escapeHtml(data.link)}">Ver pedido</a></p>`,
  };
}
