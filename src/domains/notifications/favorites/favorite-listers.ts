import type { AlbumProgressReader } from '@/domains/collection/collection.contract';
import type { CardPricesReader } from '@/domains/marketplace/listings/listings.contract';
import { buildPaginationMeta, toSkipTake, type Paginated } from '@/shared/utils/pagination';

import type { FavoriteTargetKey } from './favorite-targets';
import type {
  FavoriteAlbumsPages,
  FavoriteCardsPages,
  FavoriteGroupsPages,
  FavoritesPageQuery,
} from './favorites.repository';
import type {
  FavoriteAlbumItem,
  FavoriteCardItem,
  FavoriteGroupItem,
  FavoriteItems,
} from './favorites.types';
import type { ListFavoritesQuery } from './favorites.validator';

export interface FavoritesLister<Item> {
  list(userId: string, query: ListFavoritesQuery): Promise<Paginated<Item>>;
}

/**
 * Uma listagem por tipo, com o item do tipo: um tipo novo em `FAVORITE_TARGET_KEYS` sem a
 * listagem dele não compila.
 */
export type FavoritesListers = {
  [Type in FavoriteTargetKey]: FavoritesLister<FavoriteItems[Type]>;
};

const pageQueryOf = (query: ListFavoritesQuery): FavoritesPageQuery => ({
  q: query.q,
  ...toSkipTake(query),
});

export class FavoriteCardsLister implements FavoritesLister<FavoriteCardItem> {
  constructor(
    private readonly pages: FavoriteCardsPages,
    private readonly prices: CardPricesReader,
  ) {}

  async list(userId: string, query: ListFavoritesQuery): Promise<Paginated<FavoriteCardItem>> {
    const page = await this.pages.findCardsPage(userId, pageQueryOf(query));
    const prices = await this.prices.lowestPricesByCards(page.items.map(({ card }) => card.id));
    const items = page.items.map((item) => ({
      ...item,
      lowestListingPrice: prices.get(item.card.id) ?? null,
    }));
    return { items, meta: buildPaginationMeta(query, page.total) };
  }
}

export class FavoriteAlbumsLister implements FavoritesLister<FavoriteAlbumItem> {
  constructor(
    private readonly pages: FavoriteAlbumsPages,
    private readonly progress: AlbumProgressReader,
  ) {}

  async list(userId: string, query: ListFavoritesQuery): Promise<Paginated<FavoriteAlbumItem>> {
    const page = await this.pages.findAlbumsPage(userId, pageQueryOf(query));
    const albumIds = page.items.map(({ album }) => album.id);
    const progress = await this.progress.progressByAlbums(userId, albumIds);
    const items = page.items.map((item) => ({
      ...item,
      progress: progress.get(item.album.id) ?? null,
    }));
    return { items, meta: buildPaginationMeta(query, page.total) };
  }
}

export class FavoriteGroupsLister implements FavoritesLister<FavoriteGroupItem> {
  constructor(private readonly pages: FavoriteGroupsPages) {}

  async list(userId: string, query: ListFavoritesQuery): Promise<Paginated<FavoriteGroupItem>> {
    const page = await this.pages.findGroupsPage(userId, pageQueryOf(query));
    return { items: page.items, meta: buildPaginationMeta(query, page.total) };
  }
}
