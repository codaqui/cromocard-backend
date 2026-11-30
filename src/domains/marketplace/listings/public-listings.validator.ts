import { z } from '@/lib/zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';

export const PUBLIC_LISTINGS_PAGE_SIZE_DEFAULT = 8;

export const listPublicListingsQuerySchema = paginationQuerySchema.extend({
  pageSize: z.coerce.number().int().min(1).max(100).default(PUBLIC_LISTINGS_PAGE_SIZE_DEFAULT),
  sort: z.enum(['-createdAt']).default('-createdAt'),
});

export type ListPublicListingsQuery = z.infer<typeof listPublicListingsQuerySchema>;
