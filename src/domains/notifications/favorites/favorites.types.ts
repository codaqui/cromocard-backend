import type { AlbumProgress } from '@/domains/collection/collection.contract';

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

export interface FavoriteAlbumItem {
  id: string;
  favoritedAt: string;
  album: {
    id: string;
    title: string;
    publisher: string | null;
    totalCards: number;
    coverUrl: string | null;
  };
  progress: AlbumProgress | null;
}

export type FavoriteAlbumRecord = Omit<FavoriteAlbumItem, 'progress'>;

export interface FavoriteGroupItem {
  id: string;
  favoritedAt: string;
  group: { id: string; name: string; memberCount: number };
  muted: boolean;
}

/** O item que a listagem de cada tipo devolve (`FavoritesListers`). */
export interface FavoriteItems {
  cards: FavoriteCardItem;
  albums: FavoriteAlbumItem;
  groups: FavoriteGroupItem;
}

export interface FavoritesSummary {
  cards: number;
  albums: number;
  groups: number;
  total: number;
}
