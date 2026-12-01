import { createHmac, timingSafeEqual } from 'node:crypto';

import { logger } from '@/config/logger';
import { z } from '@/lib/zod';
import { offsetlessDateTimeAsUtc } from '@/shared/utils/time-zone';

import { InvalidShippingSignatureError } from './shipping.errors';
import type { ShipmentEvent } from './shipping.provider';

const optionalText = z.string().trim().min(1).nullish();

const eventSchema = z.object({
  event: z.string(),
  data: z.object({
    id: z.union([z.string(), z.number()]).transform(String),
    tracking: optionalText,
    posted_at: optionalText,
    delivered_at: optionalText,
  }),
});

type EventData = z.infer<typeof eventSchema>['data'];

function signatureOf(rawBody: Buffer, secret: string): Buffer {
  return createHmac('sha256', secret).update(rawBody).digest();
}

function isSigned(rawBody: Buffer, signature: string | undefined, secret: string | undefined) {
  if (!signature || !secret) return false;
  const expected = signatureOf(rawBody, secret);
  const received = Buffer.from(signature, 'base64');
  return received.length === expected.length && timingSafeEqual(received, expected);
}

function eventDateOf(value: string | null | undefined): Date {
  const parsed = value ? (offsetlessDateTimeAsUtc(value) ?? new Date(value)) : null;
  return parsed && !Number.isNaN(parsed.getTime()) ? parsed : new Date();
}

/** Corpo assinado que não é JSON vira `undefined`, e o evento é ignorado com 200 em vez de 500. */
function jsonOf(rawBody: Buffer): unknown {
  try {
    return JSON.parse(rawBody.toString('utf8'));
  } catch {
    return undefined;
  }
}

const shipmentEventReaders = new Map<string, (data: EventData) => ShipmentEvent>([
  [
    'order.posted',
    ({ id, tracking, posted_at }) => ({
      type: 'posted',
      labelId: id,
      at: eventDateOf(posted_at),
      trackingCode: tracking ?? null,
    }),
  ],
  [
    'order.delivered',
    ({ id, delivered_at }) => ({ type: 'delivered', labelId: id, at: eventDateOf(delivered_at) }),
  ],
]);

export function signShippingWebhook(rawBody: Buffer, secret: string): string {
  return signatureOf(rawBody, secret).toString('base64');
}

export function shipmentEventFromSignedBody(
  rawBody: Buffer,
  signature: string | undefined,
  secret: string | undefined,
): ShipmentEvent | null {
  if (!isSigned(rawBody, signature, secret)) throw new InvalidShippingSignatureError();
  const parsed = eventSchema.safeParse(jsonOf(rawBody));
  if (!parsed.success) return null;
  const { event, data } = parsed.data;
  const read = shipmentEventReaders.get(event);
  if (read) return read(data);
  logger.info({ event, labelId: data.id }, 'Evento do Melhor Envio ignorado');
  return null;
}
