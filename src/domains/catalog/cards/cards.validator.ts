import { z } from '@/lib/zod';

export const CARD_SEARCH_MIN_LENGTH = 2;
export const CARD_SEARCH_MAX_LENGTH = 60;

export const cardIdParamSchema = z.object({ id: z.uuid() });

export const searchCardsQuerySchema = z.object({
  q: z.string().trim().min(CARD_SEARCH_MIN_LENGTH).max(CARD_SEARCH_MAX_LENGTH),
  albumId: z.uuid().optional(),
});

export type SearchCardsQuery = z.infer<typeof searchCardsQuerySchema>;
