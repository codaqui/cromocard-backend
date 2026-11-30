import { buildPaginationMeta, type Paginated } from '@/shared/utils/pagination';
import { daysBefore } from '@/shared/utils/time-zone';

import type { CardPricesReader } from './listings.contract';
import type { PublicListingsRepository } from './public-listings.repository';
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

export type Clock = () => Date;

const presentIds = (ids: (string | null)[]): string[] => [
  ...new Set(ids.filter((id): id is string => id !== null)),
];

export class PublicListingsService {
  constructor(
    private readonly repository: PublicListingsRepository,
    private readonly prices: CardPricesReader,
    private readonly now: Clock = () => new Date(),
  ) {}

  async listRecent(query: ListPublicListingsQuery): Promise<Paginated<PublicListing>> {
    const { items, total } = await this.repository.findRecent(query);
    const roots = await this.repository.findRootCategories(presentIds(items.map(categoryIdOf)));
    return {
      items: items.map((item) => toPublicListing(item, roots)),
      meta: buildPaginationMeta(query, total),
    };
  }

  async listMostWanted(): Promise<MostWantedCard[]> {
    const since = daysBefore(this.now(), MOST_WANTED_WINDOW_DAYS);
    const records = await this.repository.findMostWanted(since, MOST_WANTED_LIMIT);
    const [roots, prices] = await Promise.all([
      this.repository.findRootCategories(presentIds(records.map(({ categoryId }) => categoryId))),
      this.prices.lowestPricesByCards(records.map(({ cardId }) => cardId)),
    ]);
    return records.map(({ cardId, name, frontImageUrl, categoryId, salesCount }) => ({
      card: { id: cardId, name, imageUrl: frontImageUrl },
      category: rootOf(categoryId, roots),
      salesCount,
      fromPrice: prices.get(cardId) ?? null,
    }));
  }
}
