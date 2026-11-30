import type { CardPricesReader } from '@/domains/marketplace/listings/listings.contract';
import { buildPaginationMeta, toSkipTake, type Paginated } from '@/shared/utils/pagination';

import { type FavoriteTargetKey, favoriteTargets } from './favorite-targets';
import type { FavoritesRepository } from './favorites.repository';
import type {
  FavoriteCardItem,
  FavoriteRef,
  FavoriteState,
  FavoritesSummary,
} from './favorites.types';
import type { ListFavoritesQuery } from './favorites.validator';

type FavoritesLister = (
  userId: string,
  query: ListFavoritesQuery,
) => Promise<Paginated<FavoriteCardItem>>;

export class FavoritesService {
  /** Uma listagem por tipo: um tipo novo em `FAVORITE_TARGET_KEYS` sem a listagem dele não compila. */
  private readonly listers: Record<FavoriteTargetKey, FavoritesLister> = {
    cards: (userId, query) => this.listCards(userId, query),
  };

  constructor(
    private readonly repository: FavoritesRepository,
    private readonly prices: CardPricesReader,
  ) {}

  async status(userId: string, ref: FavoriteRef): Promise<FavoriteState> {
    return { favorited: await this.repository.isFavorited(userId, ref) };
  }

  async add(userId: string, ref: FavoriteRef): Promise<FavoriteState> {
    if (!(await this.repository.isTargetAvailable(ref)))
      throw favoriteTargets[ref.target].notFound();
    await this.repository.add(userId, ref);
    return { favorited: true };
  }

  async remove(userId: string, ref: FavoriteRef): Promise<void> {
    await this.repository.remove(userId, ref);
  }

  list(
    userId: string,
    type: FavoriteTargetKey,
    query: ListFavoritesQuery,
  ): Promise<Paginated<FavoriteCardItem>> {
    return this.listers[type](userId, query);
  }

  async listCards(userId: string, query: ListFavoritesQuery): Promise<Paginated<FavoriteCardItem>> {
    const page = await this.repository.findCardsPage(userId, { q: query.q, ...toSkipTake(query) });
    const prices = await this.prices.lowestPricesByCards(page.items.map(({ card }) => card.id));
    const items = page.items.map((item) => ({
      ...item,
      lowestListingPrice: prices.get(item.card.id) ?? null,
    }));
    return { items, meta: buildPaginationMeta(query, page.total) };
  }

  summary(userId: string): Promise<FavoritesSummary> {
    return this.repository.summary(userId);
  }
}
