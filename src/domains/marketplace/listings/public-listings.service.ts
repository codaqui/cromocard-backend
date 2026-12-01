import type {
  CategoryRootsReader,
  CategorySubtreeReader,
} from '@/domains/catalog/category-roots.service';
import type { Clock } from '@/shared/types/clock';
import { buildPaginationMeta, type Paginated } from '@/shared/utils/pagination';
import { daysBefore } from '@/shared/utils/time-zone';

import type { CardPricesReader } from './listings.contract';
import type { PublicListingsFilter, PublicListingsRepository } from './public-listings.repository';
import type { ListPublicListingsQuery } from './public-listings.validator';
import {
  categoryIdOf,
  type MostWantedCard,
  type PublicListing,
  rootOf,
  toPublicListing,
} from './public-listings.view';

export const MOST_WANTED_WINDOW_DAYS = 30;
export const MOST_WANTED_LIMIT = 4;

const presentIds = (ids: (string | null)[]): string[] =>
  ids.filter((id): id is string => id !== null);

export interface PublicListingsDependencies {
  repository: PublicListingsRepository;
  prices: CardPricesReader;
  categoryRoots: CategoryRootsReader & CategorySubtreeReader;
}

export class PublicListingsService {
  constructor(
    private readonly deps: PublicListingsDependencies,
    private readonly now: Clock = () => new Date(),
  ) {}

  async list(query: ListPublicListingsQuery): Promise<Paginated<PublicListing>> {
    const { items, total } = await this.deps.repository.findPage(await this.filterOf(query));
    const roots = await this.deps.categoryRoots.rootsOf(presentIds(items.map(categoryIdOf)));
    return {
      items: items.map((item) => toPublicListing(item, roots)),
      meta: buildPaginationMeta(query, total),
    };
  }

  private async filterOf({
    categoryId,
    ...rest
  }: ListPublicListingsQuery): Promise<PublicListingsFilter> {
    if (!categoryId) return rest;
    return { ...rest, categoryIds: await this.deps.categoryRoots.subtreeOf(categoryId) };
  }

  async listMostWanted(): Promise<MostWantedCard[]> {
    const since = daysBefore(this.now(), MOST_WANTED_WINDOW_DAYS);
    const records = await this.deps.repository.findMostWanted(since, MOST_WANTED_LIMIT);
    const [roots, prices] = await Promise.all([
      this.deps.categoryRoots.rootsOf(presentIds(records.map(({ categoryId }) => categoryId))),
      this.deps.prices.lowestPricesByCards(records.map(({ cardId }) => cardId)),
    ]);
    return records.map(({ cardId, name, frontImageUrl, categoryId, salesCount }) => ({
      card: { id: cardId, name, imageUrl: frontImageUrl },
      category: rootOf(categoryId, roots),
      salesCount,
      fromPrice: prices.get(cardId) ?? null,
    }));
  }
}
