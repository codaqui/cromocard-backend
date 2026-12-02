import { CardNotFoundError } from '@/domains/catalog/catalog.errors';
import type {
  CardListingsReader,
  ListCardListingsQuery,
  ListingSummary,
} from '@/domains/marketplace/listings/listings.contract';
import type { Clock } from '@/shared/types/clock';
import type { Paginated } from '@/shared/utils/pagination';
import { daysBefore } from '@/shared/utils/time-zone';

import type { CardsRepository } from './cards.repository';
import type { SearchCardsQuery } from './cards.validator';
import {
  type CardInCollection,
  type CardProfile,
  type CardSearchResult,
  toCardProfile,
  toCardSearchResult,
} from './cards.view';

export const MARKET_PRICE_WINDOW_DAYS = 30;
export const CARD_SEARCH_LIMIT = 20;

/** As cartas de uma lista que o cliente tem na coleção (CCD022), lidas pela service exportada da coleção. */
export interface CardCollectionReader {
  heldCards(userId: string, cardIds: string[]): Promise<Map<string, CardInCollection>>;
}

export interface CardsServiceReaders {
  listings: CardListingsReader;
  collection: CardCollectionReader;
}

export class CardsService {
  constructor(
    private readonly repository: CardsRepository,
    private readonly readers: CardsServiceReaders,
    private readonly now: Clock = () => new Date(),
  ) {}

  async getProfile(id: string): Promise<CardProfile> {
    const card = await this.repository.findPublicById(id);
    if (!card) throw new CardNotFoundError();

    const [averagePrice, listings] = await Promise.all([
      this.repository.averageSalePriceSince(id, this.marketWindowStart()),
      this.readers.listings.summarizeByCard(id),
    ]);
    return toCardProfile(card, averagePrice, listings);
  }

  async listListings(
    cardId: string,
    query: ListCardListingsQuery,
  ): Promise<Paginated<ListingSummary>> {
    if (!(await this.repository.existsPublic(cardId))) throw new CardNotFoundError();
    return this.readers.listings.listAvailableByCard(cardId, query);
  }

  async search(userId: string, query: SearchCardsQuery): Promise<CardSearchResult[]> {
    const cards = await this.repository.searchActive({ ...query, limit: CARD_SEARCH_LIMIT });
    const held = await this.readers.collection.heldCards(
      userId,
      cards.map(({ id }) => id),
    );
    return cards.map((card) => toCardSearchResult(card, held.get(card.id) ?? null));
  }

  private marketWindowStart(): Date {
    return daysBefore(this.now(), MARKET_PRICE_WINDOW_DAYS);
  }
}
