import {
  ALBUM_PUBLISHER_MAX_LENGTH,
  ALBUM_TITLE_MAX_LENGTH,
  CARD_NAME_MAX_LENGTH,
  CARD_NUMBER_MAX_LENGTH,
  LANGUAGE_CODE_MAX_LENGTH,
} from '@/domains/catalog/catalog.validator';
import { z } from '@/lib/zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';

const URL_MAX_LENGTH = 255;
const YEAR_MAX = 32767;

export const MY_REQUESTS_PAGE_SIZE_DEFAULT = 3;

const requiredText = (max: number, message: string) =>
  z.string({ error: message }).trim().min(1, { error: message }).max(max);

const requiredReference = (message: string) => z.uuid({ error: message });

const imageUrl = z.url().max(URL_MAX_LENGTH);

/** Os dados da carta sugerida, nas chaves que a aprovação lê (`createCardSchema`, CCD064). */
export const cardRequestDataSchema = z.object({
  name: requiredText(CARD_NAME_MAX_LENGTH, 'Informe o nome da carta.'),
  number: requiredText(CARD_NUMBER_MAX_LENGTH, 'Informe o número.'),
  albumId: requiredReference('Informe o álbum.').nullable(),
  categoryId: z.uuid().nullable().optional(),
  rarityId: requiredReference('Informe a raridade.'),
  languageId: requiredReference('Informe o idioma.'),
  releaseYear: z.number().int().min(1).max(YEAR_MAX).nullable().optional(),
  frontImageUrl: z.url({ error: 'Informe a foto da frente.' }).max(URL_MAX_LENGTH),
  backImageUrl: imageUrl.nullable().optional(),
});

/** Os dados do álbum sugerido, nas chaves que a aprovação lê (`createAlbumSchema`, CCD064; CCD010, L4). */
export const albumRequestDataSchema = z.object({
  title: requiredText(ALBUM_TITLE_MAX_LENGTH, 'Informe o nome do álbum.'),
  publisher: requiredText(ALBUM_PUBLISHER_MAX_LENGTH, 'Informe a editora.'),
  year: z.number({ error: 'Informe o ano.' }).int().min(1).max(YEAR_MAX),
  categoryId: requiredReference('Informe a franquia.'),
  totalCards: z.number().int().min(1).max(YEAR_MAX).nullable().optional(),
  referenceUrl: z.url().max(URL_MAX_LENGTH).nullable().optional(),
  languageCode: z.string().trim().min(2).max(LANGUAGE_CODE_MAX_LENGTH).nullable().optional(),
  coverUrl: imageUrl.nullable().optional(),
});

export const createCatalogRequestSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('CARD'), data: cardRequestDataSchema }),
  z.object({ type: z.literal('ALBUM'), data: albumRequestDataSchema }),
]);

export const listMyCatalogRequestsQuerySchema = paginationQuerySchema.extend({
  pageSize: z.coerce.number().int().min(1).max(100).default(MY_REQUESTS_PAGE_SIZE_DEFAULT),
});

export type CardRequestData = z.infer<typeof cardRequestDataSchema>;
export type AlbumRequestData = z.infer<typeof albumRequestDataSchema>;
export type CreateCatalogRequestInput = z.infer<typeof createCatalogRequestSchema>;
export type ListMyCatalogRequestsQuery = z.infer<typeof listMyCatalogRequestsQuerySchema>;
