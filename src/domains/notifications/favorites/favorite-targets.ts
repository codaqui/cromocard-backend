import { AlbumNotFoundError, CardNotFoundError } from '@/domains/catalog/catalog.errors';
import { GroupNotFoundError, NotGroupMemberError } from '@/domains/community/community.errors';
import { FavoriteType } from '@/generated/prisma/enums';
import type { AppError } from '@/shared/errors/app-error';

import type { TargetRefusal } from './favorite-availability';
import { GroupUnavailableError } from './favorites.errors';

export const FAVORITE_TARGET_KEYS = ['cards', 'albums', 'groups'] as const;

export type FavoriteTargetKey = (typeof FAVORITE_TARGET_KEYS)[number];

export interface FavoriteTarget {
  type: FavoriteType;
  column: 'card_id' | 'album_id' | 'group_id';
  field: 'cardId' | 'albumId' | 'groupId';
  reject: (refusal: TargetRefusal) => AppError;
}

const groupRefusals: Record<TargetRefusal, () => AppError> = {
  NOT_FOUND: () => new GroupNotFoundError(),
  NOT_MEMBER: () => new NotGroupMemberError(),
  UNAVAILABLE: () => new GroupUnavailableError(),
};

export const favoriteTargets: Record<FavoriteTargetKey, FavoriteTarget> = {
  cards: {
    type: FavoriteType.CARD,
    column: 'card_id',
    field: 'cardId',
    reject: () => new CardNotFoundError(),
  },
  albums: {
    type: FavoriteType.ALBUM,
    column: 'album_id',
    field: 'albumId',
    reject: () => new AlbumNotFoundError(),
  },
  groups: {
    type: FavoriteType.GROUP,
    column: 'group_id',
    field: 'groupId',
    reject: (refusal) => groupRefusals[refusal](),
  },
};
