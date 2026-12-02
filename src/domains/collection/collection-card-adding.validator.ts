import { z } from '@/lib/zod';

export const MAX_ADDED_QUANTITY = 999;
const QUANTITY_MESSAGE = `Informe um número inteiro de 1 a ${String(MAX_ADDED_QUANTITY)}.`;

export const addCardBodySchema = z.object({
  cardId: z.uuid({ error: 'Informe uma carta válida.' }),
  quantity: z
    .number({ error: QUANTITY_MESSAGE })
    .int({ error: QUANTITY_MESSAGE })
    .min(1, { error: QUANTITY_MESSAGE })
    .max(MAX_ADDED_QUANTITY, { error: QUANTITY_MESSAGE })
    .default(1),
});

export type AddCardBody = z.infer<typeof addCardBodySchema>;
