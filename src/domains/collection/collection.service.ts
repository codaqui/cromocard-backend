import { buildPaginationMeta, type PaginationMeta, toSkipTake } from '@/shared/utils/pagination';
import { BRASILIA_TIME_ZONE, type DateRange, daysBefore } from '@/shared/utils/time-zone';

import type { AlbumProgress, AlbumProgressReader } from './collection.contract';
import type {
  CardStatusCounts,
  CollectionCardsRepository,
  CollectionCategory,
  PricedCardRow,
} from './collection-cards.repository';
import type {
  AlbumCategoryOption,
  CollectionCategoriesRepository,
} from './collection-categories.repository';
import {
  type CardPricesInCents,
  type CollectionPrices,
  PRICE_WINDOW_DAYS,
  recentPriceWindow,
} from './collection-prices';
import { CollectionAlbumNotFoundError } from './collection.errors';
import type {
  ActiveAlbum,
  AlbumMarks,
  CollectionOwner,
  CollectionRepository,
} from './collection.repository';
import type { ListCollectionCardsQuery } from './collection.validator';

export const RECENT_OWNED_DAYS = 7;
const CENTS_PER_REAL = 100;
const MAX_PERCENTAGE = 100;
const PERCENT_SCALE = 100;
const PERCENTAGE_DECIMALS = 2;

export interface CollectionServiceDeps {
  collections: CollectionRepository;
  cards: CollectionCardsRepository;
  categories: CollectionCategoriesRepository;
  prices: CollectionPrices;
  now: () => Date;
}

export interface CollectionCardItem extends Omit<
  PricedCardRow,
  'averageCents' | 'lowestListingCents'
> {
  averagePrice: string | null;
  lowestListingPrice: string | null;
}

export interface CollectionCardsList {
  items: CollectionCardItem[];
  meta: PaginationMeta & { counts: CardStatusCounts; categories: CollectionCategory[] };
}

export interface CardTotals {
  total: number;
  owned: number;
  missing: number;
  /** Cópias além da primeira (L3); a aba Repetidas conta cartas (`duplicateCards`). */
  extraCopies: number;
}

export interface EstimatedValue {
  amount: string;
  variationPercent: number | null;
}

export interface FeaturedAlbum {
  albumId: string;
  title: string;
  coverUrl: string | null;
  ownedCards: number;
  totalCards: number;
  progressPercentage: number;
}

export interface CollectionSummary {
  collector: { firstName: string; memberSince: string };
  activeAlbums: number;
  averageProgress: number;
  cards: CardTotals;
  ownedLast7Days: number;
  estimatedValue: EstimatedValue;
  featuredAlbum: FeaturedAlbum | null;
}

const memberSinceFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: BRASILIA_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const roundTo = (value: number, places: number) => Number(value.toFixed(places));
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

function collectorOf({ name, createdAt }: CollectionOwner) {
  const firstName = name.trim().replace(/\s.*$/s, '');
  return { firstName, memberSince: memberSinceFormat.format(createdAt) };
}

function cardTotalsOf(albums: ActiveAlbum[], marks: AlbumMarks[]): CardTotals {
  const total = sum(albums.map(({ album }) => album.totalCards));
  const owned = sum(marks.map((mark) => mark.owned));
  const extraCopies = sum(marks.map((mark) => mark.extraCopies));
  return { total, owned, missing: Math.max(total - owned, 0), extraCopies };
}

function lastMarkedAlbumId(marks: AlbumMarks[]): string | undefined {
  const [latest] = [...marks].sort(
    (first, second) => second.lastMarkedAt.getTime() - first.lastMarkedAt.getTime(),
  );
  return latest?.albumId;
}

function pickFeatured(albums: ActiveAlbum[], marks: AlbumMarks[]): ActiveAlbum | undefined {
  const lastMarked = lastMarkedAlbumId(marks);
  return (
    albums.find(({ isFavorite }) => isFavorite) ??
    albums.find(({ albumId }) => albumId === lastMarked) ??
    albums[0]
  );
}

function cappedOwnedPercentage(ownedCards: number, totalCards: number): number {
  if (totalCards <= 0) return 0;
  const percentage = (ownedCards / totalCards) * PERCENT_SCALE;
  return roundTo(Math.min(percentage, MAX_PERCENTAGE), PERCENTAGE_DECIMALS);
}

function progressOf({ albumId, album }: ActiveAlbum, marks: AlbumMarks[]): AlbumProgress {
  const ownedCards = marks.find((mark) => mark.albumId === albumId)?.owned ?? 0;
  const { totalCards } = album;
  return { ownedCards, totalCards, percentage: cappedOwnedPercentage(ownedCards, totalCards) };
}

function averageProgressOf(albums: ActiveAlbum[], marks: AlbumMarks[]): number {
  if (albums.length === 0) return 0;
  const percentages = albums.map((album) => progressOf(album, marks).percentage);
  return roundTo(sum(percentages) / albums.length, PERCENTAGE_DECIMALS);
}

function featuredAlbumOf(albums: ActiveAlbum[], marks: AlbumMarks[]): FeaturedAlbum | null {
  const featured = pickFeatured(albums, marks);
  if (!featured) return null;
  const { ownedCards, totalCards, percentage } = progressOf(featured, marks);
  const { albumId, album } = featured;
  return {
    albumId,
    title: album.title,
    coverUrl: album.coverUrl,
    ownedCards,
    totalCards,
    progressPercentage: percentage,
  };
}

function variationOf(currentCents: number, previousCents: number): number | null {
  if (previousCents === 0) return null;
  return roundTo(((currentCents - previousCents) / previousCents) * 100, 1);
}

export const formatCents = (cents: number) => (cents / CENTS_PER_REAL).toFixed(2);
const toMoney = (cents: number | null) => (cents === null ? null : formatCents(cents));

function toItem({ averageCents, lowestListingCents, ...row }: PricedCardRow): CollectionCardItem {
  return {
    ...row,
    averagePrice: toMoney(averageCents),
    lowestListingPrice: toMoney(lowestListingCents),
  };
}

export class CollectionService implements AlbumProgressReader {
  constructor(private readonly deps: CollectionServiceDeps) {}

  async getSummary(userId: string): Promise<CollectionSummary> {
    const { collections } = this.deps;
    const { id, owner } = await collections.findOrCreateByUserId(userId);
    const [albums, marks, estimatedValue, ownedLast7Days] = await Promise.all([
      collections.findActiveAlbums(id),
      collections.countMarksByAlbum(id),
      this.estimateValue(id),
      collections.countOwnedSince(id, daysBefore(this.deps.now(), RECENT_OWNED_DAYS)),
    ]);
    return {
      collector: collectorOf(owner),
      activeAlbums: albums.length,
      averageProgress: averageProgressOf(albums, marks),
      cards: cardTotalsOf(albums, marks),
      ownedLast7Days,
      estimatedValue,
      featuredAlbum: featuredAlbumOf(albums, marks),
    };
  }

  async listCards(userId: string, query: ListCollectionCardsQuery): Promise<CollectionCardsList> {
    const { id } = await this.deps.collections.findOrCreateByUserId(userId);
    const { cards } = this.deps;
    const { status, q, categoryId, albumId } = query;
    const [page, counts, categories] = await Promise.all([
      cards.findPage(
        id,
        { status, q, categoryId, albumId },
        { ...toSkipTake(query), priceWindow: this.priceWindows()[0] },
      ),
      cards.countByStatus(id),
      cards.listCategories(id),
    ]);
    return {
      items: page.rows.map(toItem),
      meta: { ...buildPaginationMeta(query, page.total), counts, categories },
    };
  }

  async progressByAlbums(userId: string, albumIds: string[]): Promise<Map<string, AlbumProgress>> {
    const { collections } = this.deps;
    const collectionId =
      albumIds.length > 0 ? await collections.findActiveIdByUserId(userId) : null;
    if (!collectionId) return new Map();
    const [albums, marks] = await Promise.all([
      collections.findActiveAlbums(collectionId),
      collections.countMarksByAlbum(collectionId),
    ]);
    const wanted = new Set(albumIds);
    return new Map(
      albums
        .filter(({ albumId }) => wanted.has(albumId))
        .map((album) => [album.albumId, progressOf(album, marks)]),
    );
  }

  async listAlbumCategories(userId: string, albumId: string): Promise<AlbumCategoryOption[]> {
    const { id } = await this.deps.collections.findOrCreateByUserId(userId);
    const target = { collectionId: id, albumId };
    const { categories } = this.deps;
    if (!(await categories.isAlbumInCollection(target))) throw new CollectionAlbumNotFoundError();
    return categories.listAlbumOptions(target);
  }

  cardIdsInCollections(cardIds: string[]): Promise<string[]> {
    return this.deps.cards.findCardIdsInCollections(cardIds);
  }

  private averagePricesOf(cardIds: string[], range: DateRange): Promise<CardPricesInCents> {
    if (cardIds.length === 0) return Promise.resolve(new Map<string, number>());
    return this.deps.prices.averagePrices(cardIds, range);
  }

  private async estimateValue(collectionId: string): Promise<EstimatedValue> {
    const cardIds = await this.deps.collections.findOwnedCardIds(collectionId);
    const [current, previous] = this.priceWindows();
    const [currentCents, previousCents] = await Promise.all([
      this.valueInCents(cardIds, current),
      this.valueInCents(cardIds, previous),
    ]);
    return {
      amount: formatCents(currentCents),
      variationPercent: variationOf(currentCents, previousCents),
    };
  }

  private priceWindows(): [DateRange, DateRange] {
    const current = recentPriceWindow(this.deps.now());
    return [current, { from: daysBefore(current.to, PRICE_WINDOW_DAYS * 2), to: current.from }];
  }

  private async valueInCents(cardIds: string[], range: DateRange): Promise<number> {
    const prices = await this.averagePricesOf(cardIds, range);
    return sum(cardIds.map((cardId) => prices.get(cardId) ?? 0));
  }
}
