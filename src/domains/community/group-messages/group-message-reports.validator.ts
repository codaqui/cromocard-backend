import { z } from '@/lib/zod';

import { GROUP_MESSAGE_REPORT_REASONS } from './group-message-report-reasons';

export const GROUP_MESSAGE_REPORT_DESCRIPTION_MAX_LENGTH = 500;

export const messageReportParamsSchema = z.object({
  id: z.uuid({ error: 'Identificador inválido.' }),
  messageId: z.uuid({ error: 'Identificador da mensagem inválido.' }),
});

export const groupMessageReportSchema = z
  .object({
    reason: z.enum(GROUP_MESSAGE_REPORT_REASONS, { error: 'Escolha o motivo da denúncia.' }),
    description: z
      .string()
      .trim()
      .max(GROUP_MESSAGE_REPORT_DESCRIPTION_MAX_LENGTH, {
        error: `Escreva os detalhes em até ${GROUP_MESSAGE_REPORT_DESCRIPTION_MAX_LENGTH} caracteres.`,
      })
      .optional()
      .transform((value) => value || undefined),
  })
  .refine(({ reason, description }) => reason !== 'OTHER' || description, {
    error: 'Conte o que aconteceu quando o motivo for "Outro motivo".',
    path: ['description'],
  });

export type GroupMessageReportInput = z.infer<typeof groupMessageReportSchema>;
