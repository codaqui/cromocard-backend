import { CollectionCardStatus } from '@/generated/prisma/enums';
import { z } from '@/lib/zod';

export const cardIdParamSchema = z.object({
  cardId: z.uuid({ error: 'Informe uma carta válida.' }),
});

export const markCardBodySchema = z.object({
  status: z.enum(CollectionCardStatus, { error: 'Escolha possuo, faltante ou repetida.' }),
});

export type MarkCardBody = z.infer<typeof markCardBodySchema>;
