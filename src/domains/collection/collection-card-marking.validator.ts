import { CollectionCardStatus } from '@/generated/prisma/enums';
import { z } from '@/lib/zod';

export const MAX_CARD_QUANTITY = 999;
const QUANTITY_MESSAGE = `Informe um número inteiro de 1 a ${String(MAX_CARD_QUANTITY)}.`;

export const cardIdParamSchema = z.object({
  cardId: z.uuid({ error: 'Informe uma carta válida.' }),
});

const markCardBodySchema = z.strictObject({
  status: z.enum(CollectionCardStatus, { error: 'Escolha possuo, faltante ou repetida.' }),
});

const cardQuantityBodySchema = z.strictObject({
  quantity: z
    .number({ error: QUANTITY_MESSAGE })
    .int({ error: QUANTITY_MESSAGE })
    .min(1, { error: QUANTITY_MESSAGE })
    .max(MAX_CARD_QUANTITY, { error: QUANTITY_MESSAGE }),
});

/** O `PATCH` muda o status (CCD014) ou a quantidade (CCD017) da carta, um de cada vez. */
export const updateCollectionCardBodySchema = z.union(
  [markCardBodySchema, cardQuantityBodySchema],
  {
    error: `Informe o status (possuo, faltante ou repetida) ou a quantidade, de 1 a ${String(MAX_CARD_QUANTITY)}.`,
  },
);

export type UpdateCollectionCardBody = z.infer<typeof updateCollectionCardBodySchema>;
