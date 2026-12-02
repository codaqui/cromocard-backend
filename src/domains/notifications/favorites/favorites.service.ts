import type { Paginated } from '@/shared/utils/pagination';

import type { FavoritesListers } from './favorite-listers';
import { favoriteTargets, type FavoriteTargetKey } from './favorite-targets';
import type { FavoritesRepository } from './favorites.repository';
import type {
  FavoriteItems,
  FavoriteRef,
  FavoriteState,
  FavoritesSummary,
} from './favorites.types';
import type { ListFavoritesQuery } from './favorites.validator';

export class FavoritesService {
  constructor(
    private readonly repository: FavoritesRepository,
    private readonly listers: FavoritesListers,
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

  list<Type extends FavoriteTargetKey>(
    userId: string,
    type: Type,
    query: ListFavoritesQuery,
  ): Promise<Paginated<FavoriteItems[Type]>> {
    return this.listers[type].list(userId, query);
  }

  summary(userId: string): Promise<FavoritesSummary> {
    return this.repository.summary(userId);
  }
}
