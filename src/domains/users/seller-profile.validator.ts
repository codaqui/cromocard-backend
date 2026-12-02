import { z } from '@/lib/zod';

export const STORE_NAME_MAX_LENGTH = 160;
export const STORE_BIO_MAX_LENGTH = 300;

export const updateSellerProfileSchema = z
  .object({
    storeName: z.string().trim().min(1).max(STORE_NAME_MAX_LENGTH).optional(),
    bio: z.string().trim().max(STORE_BIO_MAX_LENGTH).nullable().optional(),
    avatarUrl: z.url().max(255).nullable().optional(),
  })
  .openapi('UpdateSellerProfileInput');

export type UpdateSellerProfileInput = z.infer<typeof updateSellerProfileSchema>;
