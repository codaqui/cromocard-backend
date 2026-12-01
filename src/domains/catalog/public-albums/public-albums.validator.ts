import { z } from '@/lib/zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';

export const ALBUM_CARDS_PAGE_SIZE_DEFAULT = 8;
export const ALBUM_OPTIONS_PAGE_SIZE_DEFAULT = 100;

export const albumIdParamSchema = z.object({ id: z.uuid() });

export const listAlbumCardsQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().min(2).max(100).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).default(ALBUM_CARDS_PAGE_SIZE_DEFAULT),
});

export const listAlbumOptionsQuerySchema = paginationQuerySchema.extend({
  pageSize: z.coerce.number().int().min(1).max(100).default(ALBUM_OPTIONS_PAGE_SIZE_DEFAULT),
});

export type ListAlbumCardsQuery = z.infer<typeof listAlbumCardsQuerySchema>;
export type ListAlbumOptionsQuery = z.infer<typeof listAlbumOptionsQuerySchema>;
