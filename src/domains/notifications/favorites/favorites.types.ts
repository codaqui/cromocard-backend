import type { FavoriteTargetKey } from './favorite-targets';

export interface FavoriteRef {
  target: FavoriteTargetKey;
  id: string;
}

export interface FavoriteState {
  favorited: boolean;
}

export interface FavoriteCardItem {
  id: string;
  favoritedAt: string;
  card: {
    id: string;
    name: string;
    number: string | null;
    frontImageUrl: string | null;
    album: { id: string; title: string } | null;
  };
  lowestListingPrice: string | null;
}

export type FavoriteCardRecord = Omit<FavoriteCardItem, 'lowestListingPrice'>;

export interface FavoritesSummary {
  cards: number;
  albums: number;
  groups: number;
  total: number;
}
