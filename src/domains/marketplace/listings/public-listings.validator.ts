import { z } from '@/lib/zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';

export const PUBLIC_LISTINGS_PAGE_SIZE_DEFAULT = 8;
export const PUBLIC_LISTINGS_SORTS = ['-createdAt', 'price', '-price'] as const;

const price = z.coerce.number().min(0).max(99_999_999.99).optional();

export const listPublicListingsQuerySchema = paginationQuerySchema
  .extend({
    pageSize: z.coerce.number().int().min(1).max(100).default(PUBLIC_LISTINGS_PAGE_SIZE_DEFAULT),
    sort: z.enum(PUBLIC_LISTINGS_SORTS).default('-createdAt'),
    q: z.string().trim().min(2).max(100).optional(),
    categoryId: z.uuid().optional(),
    conditionId: z.uuid().optional(),
    sellerId: z.uuid().optional(),
    minPrice: price,
    maxPrice: price,
  })
  .refine(
    ({ minPrice, maxPrice }) =>
      minPrice === undefined || maxPrice === undefined || minPrice <= maxPrice,
    { path: ['minPrice'], message: 'O preço mínimo não pode passar do máximo' },
  );

export type ListPublicListingsQuery = z.infer<typeof listPublicListingsQuerySchema>;
export type PublicListingsSort = ListPublicListingsQuery['sort'];
