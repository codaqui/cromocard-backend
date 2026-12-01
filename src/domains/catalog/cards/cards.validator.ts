import { z } from '@/lib/zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';

export const CATALOG_SEARCH_PAGE_SIZE_DEFAULT = 8;

export const CARD_SEARCH_MIN_LENGTH = 2;
export const CARD_SEARCH_MAX_LENGTH = 60;

export const cardIdParamSchema = z.object({ id: z.uuid() });

export const searchCardsQuerySchema = z.object({
  q: z.string().trim().min(CARD_SEARCH_MIN_LENGTH).max(CARD_SEARCH_MAX_LENGTH),
  albumId: z.uuid().optional(),
});

export type SearchCardsQuery = z.infer<typeof searchCardsQuerySchema>;

export const searchCatalogQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().min(2).max(100).optional(),
  albumId: z.uuid().optional(),
  categoryId: z.uuid().optional(),
  rarityId: z.uuid().optional(),
  languageId: z.uuid().optional(),
  pageSize: z.coerce.number().int().min(1).max(100).default(CATALOG_SEARCH_PAGE_SIZE_DEFAULT),
});

export type SearchCatalogQuery = z.infer<typeof searchCatalogQuerySchema>;
