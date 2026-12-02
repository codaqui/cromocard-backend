import { CollectionCardStatus } from '@/generated/prisma/enums';
import { z } from '@/lib/zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';

export const ALBUM_CARDS_PAGE_SIZE = 24;
export const MAX_ALBUM_CARDS_PAGE_SIZE = 96;

export const albumIdParamSchema = z.object({
  albumId: z.uuid({ error: 'Informe um álbum válido.' }),
});

export const listAlbumCardsQuerySchema = paginationQuerySchema.extend({
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_ALBUM_CARDS_PAGE_SIZE)
    .default(ALBUM_CARDS_PAGE_SIZE),
  status: z
    .enum(CollectionCardStatus, { error: 'Escolha possuo, faltante ou repetida.' })
    .optional(),
  categoryId: z.uuid({ error: 'Informe uma categoria válida.' }).optional(),
});

export type ListAlbumCardsQuery = z.infer<typeof listAlbumCardsQuerySchema>;
