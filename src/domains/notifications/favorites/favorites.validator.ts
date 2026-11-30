import { z } from '@/lib/zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';

import { FAVORITE_TARGET_KEYS } from './favorite-targets';

const targetKey = z.enum(FAVORITE_TARGET_KEYS, { error: 'Tipo de favorito inválido.' });

export const favoriteTypeParamsSchema = z.object({ type: targetKey });

export const favoriteTargetParamsSchema = z.object({
  type: targetKey,
  id: z.uuid({ error: 'Identificador inválido.' }),
});

export const listFavoritesQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(90).optional(),
});

export type FavoriteTargetParams = z.infer<typeof favoriteTargetParamsSchema>;
export type ListFavoritesQuery = z.infer<typeof listFavoritesQuerySchema>;
