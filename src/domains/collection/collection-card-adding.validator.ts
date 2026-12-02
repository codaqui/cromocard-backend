import { z } from '@/lib/zod';

export const addCardBodySchema = z.object({
  cardId: z.uuid({ error: 'Informe uma carta válida.' }),
});

export type AddCardBody = z.infer<typeof addCardBodySchema>;
