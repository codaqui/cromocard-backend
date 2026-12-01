import { createHmac, timingSafeEqual } from 'node:crypto';

import { z } from '@/lib/zod';

import { InvalidShippingSignatureError } from './shipping.errors';
import type { ShipmentPosting } from './shipping.provider';

const POSTED_EVENT = 'order.posted';

const eventSchema = z.object({
  event: z.string(),
  data: z.object({
    id: z.union([z.string(), z.number()]).transform(String),
    tracking: z.string().trim().min(1).nullish(),
    posted_at: z.string().trim().min(1).nullish(),
  }),
});

function signatureOf(rawBody: Buffer, secret: string): Buffer {
  return createHmac('sha256', secret).update(rawBody).digest();
}

function isSigned(rawBody: Buffer, signature: string | undefined, secret: string | undefined) {
  if (!signature || !secret) return false;
  const expected = signatureOf(rawBody, secret);
  const received = Buffer.from(signature, 'base64');
  return received.length === expected.length && timingSafeEqual(received, expected);
}

/** Corpo assinado que não é JSON vira `undefined`, e o evento é ignorado com 200 em vez de 500. */
function jsonOf(rawBody: Buffer): unknown {
  try {
    return JSON.parse(rawBody.toString('utf8'));
  } catch {
    return undefined;
  }
}

function postedAtOf(value: string | null | undefined): Date {
  const parsed = value ? new Date(value.replace(' ', 'T')) : new Date(Number.NaN);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

export function signShippingWebhook(rawBody: Buffer, secret: string): string {
  return signatureOf(rawBody, secret).toString('base64');
}

export function postingFromSignedBody(
  rawBody: Buffer,
  signature: string | undefined,
  secret: string | undefined,
): ShipmentPosting | null {
  if (!isSigned(rawBody, signature, secret)) throw new InvalidShippingSignatureError();
  const event = eventSchema.safeParse(jsonOf(rawBody));
  if (!event.success || event.data.event !== POSTED_EVENT) return null;
  const { id, tracking, posted_at } = event.data.data;
  return { labelId: id, postedAt: postedAtOf(posted_at), trackingCode: tracking ?? null };
}
