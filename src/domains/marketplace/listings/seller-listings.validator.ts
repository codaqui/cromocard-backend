import { z } from '@/lib/zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';

export const INVALID_PRICE_MESSAGE = 'Por favor, insira um valor válido maior que zero';
export const MIN_AVAILABLE_QUANTITY = 1;
export const MAX_AVAILABLE_QUANTITY = 99;
export const MAX_DESCRIPTION_LENGTH = 2000;
export const MAX_LISTING_PHOTOS = 4;

const PRICE_FORMAT = /^\d{1,8}(\.\d{1,2})?$/;

const priceSchema = z
  .string()
  .trim()
  .refine((price) => PRICE_FORMAT.test(price) && Number(price) > 0, INVALID_PRICE_MESSAGE)
  .openapi({ example: '1850.00' });

const descriptionSchema = z
  .string()
  .trim()
  .max(MAX_DESCRIPTION_LENGTH)
  .transform((description) => description || undefined)
  .optional();

export const createListingSchema = z.object({
  cardId: z.uuid(),
  conditionId: z.uuid('Escolha a condição da carta'),
  price: priceSchema,
  availableQuantity: z.number().int().min(MIN_AVAILABLE_QUANTITY).max(MAX_AVAILABLE_QUANTITY),
  description: descriptionSchema,
  photoUrls: z.array(z.url()).max(MAX_LISTING_PHOTOS).default([]),
});

export type CreateListingInput = z.infer<typeof createListingSchema>;

export const SELLER_LISTING_TABS = ['ACTIVE', 'PAUSED', 'SOLD_OUT'] as const;
export const SELLER_LISTING_SORTS = ['-createdAt', 'price', '-price'] as const;
export const MAX_LISTING_SEARCH_LENGTH = 100;

export const listSellerListingsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(SELLER_LISTING_TABS).optional(),
  q: z
    .string()
    .trim()
    .max(MAX_LISTING_SEARCH_LENGTH)
    .transform((q) => q || undefined)
    .optional(),
  sort: z.enum(SELLER_LISTING_SORTS).default('-createdAt'),
});

export type ListSellerListingsQuery = z.infer<typeof listSellerListingsQuerySchema>;
export type SellerListingTab = (typeof SELLER_LISTING_TABS)[number];
export type SellerListingSort = (typeof SELLER_LISTING_SORTS)[number];

const editedDescriptionSchema = z
  .string()
  .trim()
  .max(MAX_DESCRIPTION_LENGTH)
  .transform((description) => description || null)
  .optional();

export const updateListingSchema = createListingSchema.omit({ cardId: true }).extend({
  description: editedDescriptionSchema,
  photoUrls: z.array(z.url()).max(MAX_LISTING_PHOTOS).optional(),
});

export type UpdateListingInput = z.infer<typeof updateListingSchema>;

export const listingIdParamsSchema = z.object({ id: z.uuid() });
