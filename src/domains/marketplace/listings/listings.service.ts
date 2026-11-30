import { buildPaginationMeta, type Paginated } from '@/shared/utils/pagination';

import type { ListingsRepository, ListingSummaryRecord } from './listings.repository';
import type { ListCardListingsQuery } from './listings.validator';

import type { CardListingsReader, CardListingsSummary, ListingSummary } from './listings.contract';
import { locationOf } from './seller-location';

function toSummary({ price, seller, ...listing }: ListingSummaryRecord): ListingSummary {
  const { addresses, ...identity } = seller;
  return {
    ...listing,
    price: price.toFixed(2),
    seller: { ...identity, location: locationOf(addresses) },
  };
}

export class ListingsService implements CardListingsReader {
  constructor(private readonly repository: ListingsRepository) {}

  async listAvailableByCard(
    cardId: string,
    query: ListCardListingsQuery,
  ): Promise<Paginated<ListingSummary>> {
    const { items, total } = await this.repository.findAvailableByCard(cardId, query);
    return { items: items.map(toSummary), meta: buildPaginationMeta(query, total) };
  }

  async summarizeByCard(cardId: string): Promise<CardListingsSummary> {
    const { activeCount, lowestPrice } = await this.repository.summarizeAvailableByCard(cardId);
    return {
      activeListingsCount: activeCount,
      lowestListingPrice: lowestPrice ? lowestPrice.toFixed(2) : null,
    };
  }
}
