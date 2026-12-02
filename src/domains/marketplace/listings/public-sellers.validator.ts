import { z } from '@/lib/zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';

export const PUBLIC_SELLERS_PAGE_SIZE_DEFAULT = 8;

export const searchSellersQuerySchema = paginationQuerySchema.extend({
  pageSize: z.coerce.number().int().min(1).max(50).default(PUBLIC_SELLERS_PAGE_SIZE_DEFAULT),
  q: z.string().trim().min(2).max(100),
});

export type SearchSellersQuery = z.infer<typeof searchSellersQuerySchema>;
