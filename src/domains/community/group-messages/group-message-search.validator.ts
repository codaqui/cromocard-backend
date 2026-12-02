import { z } from '@/lib/zod';

export const GROUP_SEARCH_PAGE_SIZE = 20;
export const MESSAGE_CONTEXT_SIZE = 25;

const uuid = z.uuid({ error: 'Identificador inválido.' });

export const groupMessageSearchQuerySchema = z.object({
  q: z
    .string({ error: 'Digite o que quer buscar.' })
    .trim()
    .min(2, { error: 'Digite pelo menos 2 caracteres.' })
    .max(100),
  authorId: uuid.optional(),
  cursor: uuid.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(GROUP_SEARCH_PAGE_SIZE),
});

export const messageContextParamsSchema = z.object({ id: uuid, messageId: uuid });

export type GroupMessageSearchQuery = z.infer<typeof groupMessageSearchQuerySchema>;
