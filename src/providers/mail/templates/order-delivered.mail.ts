import type { MailMessage } from '@/providers/mail/mail.provider';
import { BRASILIA_TIME_ZONE } from '@/shared/utils/time-zone';

import { escapeHtml } from './escape-html';

export interface OrderDeliveredMailData {
  to: string;
  name: string;
  cardName: string;
  orderCode: string;
  releaseAt: Date | null;
  link: string;
}

const dateOf = (instant: Date) =>
  new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: BRASILIA_TIME_ZONE }).format(
    instant,
  );

function paragraphsOf({ cardName, orderCode, releaseAt }: OrderDeliveredMailData): string[] {
  const release = releaseAt
    ? [`Se você não confirmar, o valor é liberado ao vendedor em ${dateOf(releaseAt)}.`]
    : [];
  return [
    `Pedido ${orderCode} • ${cardName}`,
    'A transportadora entregou a sua carta. Confira se ela chegou como anunciada e confirme o recebimento.',
    ...release,
  ];
}

export function orderDeliveredMail(data: OrderDeliveredMailData): MailMessage {
  const paragraphs = paragraphsOf(data);
  const html = paragraphs.map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`).join('');
  return {
    to: data.to,
    subject: `Sua carta ${data.cardName} foi entregue — confira e confirme o recebimento`,
    text: `Olá, ${data.name}!\n\n${paragraphs.join('\n\n')}\n\nVeja o pedido: ${data.link}`,
    html: `<p>Olá, ${escapeHtml(data.name)}!</p>${html}<p><a href="${escapeHtml(data.link)}">Ver pedido</a></p>`,
  };
}
