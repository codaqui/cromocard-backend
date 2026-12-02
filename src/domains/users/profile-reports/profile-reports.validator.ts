import { z } from '@/lib/zod';

export const PROFILE_REPORT_REASONS = [
  'Perfil falso ou bot',
  'Tentativa de golpe',
  'Conteúdo ofensivo no perfil',
  'Outro motivo',
] as const;
export const PROFILE_REPORT_DESCRIPTION_MAX_LENGTH = 500;

export const profileReportParamsSchema = z.object({
  userId: z.uuid({ error: 'Identificador inválido.' }),
});

export const profileReportSchema = z.object({
  reason: z.enum(PROFILE_REPORT_REASONS, { error: 'Escolha um motivo para enviar a denúncia.' }),
  description: z
    .string()
    .trim()
    .max(PROFILE_REPORT_DESCRIPTION_MAX_LENGTH, {
      error: `Escreva os detalhes em até ${PROFILE_REPORT_DESCRIPTION_MAX_LENGTH} caracteres.`,
    })
    .optional()
    .transform((value) => value || undefined),
});

export type ProfileReportInput = z.infer<typeof profileReportSchema>;
export type ProfileReportReason = (typeof PROFILE_REPORT_REASONS)[number];
