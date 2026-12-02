import { CollectionCardStatus } from '@/generated/prisma/enums';
import { z } from '@/lib/zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';
import { normalizeUsername } from '@/shared/validators/username';

export const DEFAULT_CARDS_PAGE_SIZE = 8;
export const MAX_CARDS_PAGE_SIZE = 48;
const MAX_SEARCH_LENGTH = 160;

export const listCollectionCardsQuerySchema = paginationQuerySchema.extend({
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_CARDS_PAGE_SIZE)
    .default(DEFAULT_CARDS_PAGE_SIZE),
  status: z
    .enum(CollectionCardStatus, { error: 'Escolha possuo, faltante ou repetida.' })
    .optional(),
  q: z
    .string()
    .trim()
    .max(MAX_SEARCH_LENGTH, { error: `Busque com até ${MAX_SEARCH_LENGTH} caracteres.` })
    .optional()
    .transform((value) => value || undefined),
  categoryId: z.uuid({ error: 'Informe uma categoria válida.' }).optional(),
  albumId: z.uuid({ error: 'Informe um álbum válido.' }).optional(),
});

export type ListCollectionCardsQuery = z.infer<typeof listCollectionCardsQuerySchema>;

export const ALBUMS_SORTS = ['recent', 'progress', 'name'] as const;

export const listCollectionAlbumsQuerySchema = z.object({
  sort: z
    .enum(ALBUMS_SORTS, { error: 'Ordene por mais recentes, maior progresso ou nome.' })
    .default('recent'),
});

export type AlbumsSort = (typeof ALBUMS_SORTS)[number];

export const sharedCollectionParamsSchema = z.object({
  username: z.string().transform(normalizeUsername),
});

export const sharedAlbumCardsParamsSchema = sharedCollectionParamsSchema.extend({
  albumId: z.uuid({ error: 'Informe um álbum válido.' }),
});

export const DEFAULT_SHARED_CARDS_PAGE_SIZE = 24;

export const sharedAlbumCardsQuerySchema = paginationQuerySchema.extend({
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_CARDS_PAGE_SIZE)
    .default(DEFAULT_SHARED_CARDS_PAGE_SIZE),
});

export type SharedAlbumCardsQuery = z.infer<typeof sharedAlbumCardsQuerySchema>;
export const collectionAlbumParamsSchema = z.object({
  albumId: z.uuid({ error: 'Informe um álbum válido.' }),
});

export const updateCollectionPrivacySchema = z.object({
  isPublic: z.boolean({ error: 'Informe se a coleção é pública.' }),
});

export type UpdateCollectionPrivacyInput = z.infer<typeof updateCollectionPrivacySchema>;

export const albumCategoriesQuerySchema = z.object({
  albumId: z.uuid({ error: 'Informe um álbum válido.' }),
});

export type AlbumCategoriesQuery = z.infer<typeof albumCategoriesQuerySchema>;
