import { CardNotFoundError } from '@/domains/catalog/catalog.errors';
import { FavoriteType } from '@/generated/prisma/enums';
import type { AppError } from '@/shared/errors/app-error';

export const FAVORITE_TARGET_KEYS = ['cards'] as const;

export type FavoriteTargetKey = (typeof FAVORITE_TARGET_KEYS)[number];

export interface FavoriteTarget {
  type: FavoriteType;
  column: 'card_id';
  field: 'cardId';
  notFound: () => AppError;
}

export const favoriteTargets: Record<FavoriteTargetKey, FavoriteTarget> = {
  cards: {
    type: FavoriteType.CARD,
    column: 'card_id',
    field: 'cardId',
    notFound: () => new CardNotFoundError(),
  },
};
