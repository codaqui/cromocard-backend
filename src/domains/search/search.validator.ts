import { z } from '@/lib/zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';

export const SEARCH_TERM_MIN_LENGTH = 2;
export const SEARCH_TERM_MAX_LENGTH = 100;
export const SEARCH_PAGE_SIZE_DEFAULT = 8;

export const searchTermSchema = z
  .string()
  .trim()
  .min(SEARCH_TERM_MIN_LENGTH)
  .max(SEARCH_TERM_MAX_LENGTH);

export const searchQuerySchema = z.object({ q: searchTermSchema });

export const searchPageQuerySchema = paginationQuerySchema.extend({
  q: searchTermSchema,
  pageSize: z.coerce.number().int().min(1).max(100).default(SEARCH_PAGE_SIZE_DEFAULT),
});

export type SearchQuery = z.infer<typeof searchQuerySchema>;
export type SearchPageQuery = z.infer<typeof searchPageQuerySchema>;
