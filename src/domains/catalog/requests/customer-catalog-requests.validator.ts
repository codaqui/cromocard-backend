import { CARD_NAME_MAX_LENGTH, CARD_NUMBER_MAX_LENGTH } from '@/domains/catalog/catalog.validator';
import { z } from '@/lib/zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';

const URL_MAX_LENGTH = 255;
const RELEASE_YEAR_MAX = 32767;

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
  releaseYear: z.number().int().min(1).max(RELEASE_YEAR_MAX).nullable().optional(),
  frontImageUrl: z.url({ error: 'Informe a foto da frente.' }).max(URL_MAX_LENGTH),
  backImageUrl: imageUrl.nullable().optional(),
});

export const createCatalogRequestSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('CARD'), data: cardRequestDataSchema }),
]);

export const listMyCatalogRequestsQuerySchema = paginationQuerySchema.extend({
  pageSize: z.coerce.number().int().min(1).max(100).default(MY_REQUESTS_PAGE_SIZE_DEFAULT),
});

export type CardRequestData = z.infer<typeof cardRequestDataSchema>;
export type CreateCatalogRequestInput = z.infer<typeof createCatalogRequestSchema>;
export type ListMyCatalogRequestsQuery = z.infer<typeof listMyCatalogRequestsQuerySchema>;
