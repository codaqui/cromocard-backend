import type { Paginated } from '@/shared/utils/pagination';

import type { FavoriteListers } from './favorite-listers';
import { favoriteTargets, type FavoriteTargetKey } from './favorite-targets';
import type { FavoritesRepository } from './favorites.repository';
import type { FavoriteItem, FavoriteRef, FavoriteState, FavoritesSummary } from './favorites.types';
import type { ListFavoritesQuery } from './favorites.validator';

export class FavoritesService {
  constructor(
    private readonly repository: FavoritesRepository,
    private readonly listers: FavoriteListers,
  ) {}

  async status(userId: string, ref: FavoriteRef): Promise<FavoriteState> {
    return { favorited: await this.repository.isFavorited(userId, ref) };
  }

  async add(userId: string, ref: FavoriteRef): Promise<FavoriteState> {
    const availability = await this.repository.targetAvailability(userId, ref);
    if (availability !== 'AVAILABLE') throw favoriteTargets[ref.target].reject(availability);
    await this.repository.add(userId, ref);
    return { favorited: true };
  }

  async remove(userId: string, ref: FavoriteRef): Promise<void> {
    await this.repository.remove(userId, ref);
  }

  list(
    userId: string,
    target: FavoriteTargetKey,
    query: ListFavoritesQuery,
  ): Promise<Paginated<FavoriteItem>> {
    return this.listers[target].list(userId, query);
  }

  summary(userId: string): Promise<FavoritesSummary> {
    return this.repository.summary(userId);
  }
}
