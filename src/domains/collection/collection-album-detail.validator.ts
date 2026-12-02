import { CollectionCardStatus } from '@/generated/prisma/enums';
import { z } from '@/lib/zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';

export const ALBUM_CARDS_PAGE_SIZE = 24;
export const MAX_ALBUM_CARDS_PAGE_SIZE = 96;
export const MAX_CARD_SEARCH_LENGTH = 60;
export const MAX_CARD_NUMBER_LENGTH = 20;

const emptyAsUndefined = (value?: string) => value || undefined;

const cardSearchSchema = z
  .string()
  .trim()
  .max(MAX_CARD_SEARCH_LENGTH, { error: `Busque com até ${MAX_CARD_SEARCH_LENGTH} caracteres.` })
  .transform(emptyAsUndefined)
  .optional();

const cardNumberSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/^#/, ''))
  .pipe(
    z.string().max(MAX_CARD_NUMBER_LENGTH, {
      error: `Informe um número de até ${MAX_CARD_NUMBER_LENGTH} caracteres.`,
    }),
  )
  .transform(emptyAsUndefined)
  .optional();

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
  q: cardSearchSchema,
  number: cardNumberSchema,
  rarityId: z.uuid({ error: 'Escolha uma raridade da lista.' }).optional(),
  languageId: z.uuid({ error: 'Escolha um idioma da lista.' }).optional(),
});

export type ListAlbumCardsQuery = z.infer<typeof listAlbumCardsQuerySchema>;
