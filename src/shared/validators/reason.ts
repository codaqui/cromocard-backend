import { z } from '@/lib/zod';

export const REASON_MIN_LENGTH = 3;
export const REASON_MAX_LENGTH = 500;
/** Motivo que cabe na coluna de 255 caracteres: advertência, moderação e cancelamento de pedido. */
export const SHORT_REASON_MAX_LENGTH = 255;

export const reasonSchema = z.string().trim().min(REASON_MIN_LENGTH).max(REASON_MAX_LENGTH);

export const reasonBodySchema = z.object({ reason: reasonSchema });

export const shortReasonBodySchema = z.object({
  reason: reasonSchema.max(SHORT_REASON_MAX_LENGTH),
});

export type ReasonBody = z.infer<typeof reasonBodySchema>;
