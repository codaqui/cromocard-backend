import type { MailMessage } from '@/providers/mail/mail.provider';

import { escapeHtml } from './escape-html';

export interface OrderShippedMailData {
  to: string;
  name: string;
  cardName: string;
  orderCode: string;
  shippingMethod: string;
  trackingCode: string | null;
  trackingUrl: string | null;
  link: string;
}

interface Tracking {
  code: string;
  url: string;
}

const trackingOf = ({ trackingCode, trackingUrl }: OrderShippedMailData): Tracking | null =>
  trackingCode && trackingUrl ? { code: trackingCode, url: trackingUrl } : null;

function textOf(data: OrderShippedMailData, summary: string, tracking: Tracking | null): string {
  const intro = `Olá, ${data.name}!\n\n${summary}\n\nO vendedor gerou a etiqueta e vai postar a carta.`;
  const follow = tracking
    ? ` Código de rastreio: ${tracking.code} (${data.shippingMethod}).\n\nAcompanhe a entrega: ${tracking.url}`
    : ` Envio por ${data.shippingMethod}; o código de rastreio chega quando a carta for postada.`;
  return `${intro}${follow}\n\nVeja o pedido: ${data.link}`;
}

function htmlOf(data: OrderShippedMailData, summary: string, tracking: Tracking | null): string {
  const follow = tracking
    ? ` Código de rastreio: ${escapeHtml(tracking.code)} (${escapeHtml(data.shippingMethod)}).</p><p><a href="${escapeHtml(tracking.url)}">Acompanhar a entrega</a> · `
    : ` Envio por ${escapeHtml(data.shippingMethod)}; o código de rastreio chega quando a carta for postada.</p><p>`;
  return `<p>Olá, ${escapeHtml(data.name)}!</p><p><strong>${escapeHtml(summary)}</strong></p><p>O vendedor gerou a etiqueta e vai postar a carta.${follow}<a href="${escapeHtml(data.link)}">Ver pedido</a></p>`;
}

export function orderShippedMail(data: OrderShippedMailData): MailMessage {
  const summary = `Pedido ${data.orderCode} • ${data.cardName}`;
  const tracking = trackingOf(data);
  return {
    to: data.to,
    subject: `Seu pedido foi enviado — ${data.cardName}`,
    text: textOf(data, summary, tracking),
    html: htmlOf(data, summary, tracking),
  };
}
