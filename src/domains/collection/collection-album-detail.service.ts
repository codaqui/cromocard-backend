import { buildPaginationMeta, type Paginated, toSkipTake } from '@/shared/utils/pagination';
import { type DateRange, daysBefore } from '@/shared/utils/time-zone';

import { CollectionAlbumNotFoundError } from './collection.errors';
import type {
  AlbumScope,
  AlbumCardCounts,
  AlbumCardRow,
  CollectionAlbumDetailRepository,
  CollectionAlbumOption,
  CollectionAlbumRecord,
} from './collection-album-detail.repository';
import type { ListAlbumCardsQuery } from './collection-album-detail.validator';
import type { CollectionPrices } from './collection-prices';

export const AVERAGE_PRICE_DAYS = 30;
const CENTS_PER_REAL = 100;

export interface CollectionAlbumDetailServiceDeps {
  albums: CollectionAlbumDetailRepository;
  prices: Pick<CollectionPrices, 'averagePrices'>;
  now: () => Date;
}

export interface CollectionAlbumDetail extends Omit<CollectionAlbumRecord, 'collectionId'> {
  counts: AlbumCardCounts;
  /** Soma da média de venda das cartas possuídas, em reais, pela regra da CCD007 (CCD019 L10). */
  estimatedValue: string;
  collectionAlbums: CollectionAlbumOption[];
}

export interface AlbumCardItem extends Omit<AlbumCardRow, 'averageCents'> {
  averagePrice: string | null;
}

const formatCents = (cents: number) => (cents / CENTS_PER_REAL).toFixed(2);
const toReais = (cents: number | null) => (cents === null ? null : formatCents(cents));
const sum = (values: Iterable<number>) => [...values].reduce((total, value) => total + value, 0);

const toItem = ({ averageCents, ...row }: AlbumCardRow): AlbumCardItem => ({
  ...row,
  averagePrice: toReais(averageCents),
});

export class CollectionAlbumDetailService {
  constructor(private readonly deps: CollectionAlbumDetailServiceDeps) {}

  async getAlbum(userId: string, albumId: string): Promise<CollectionAlbumDetail> {
    const { collectionId, ...album } = await this.albumInCollection(userId, albumId);
    const { albums } = this.deps;
    const scope = { collectionId, albumId };
    const [counts, estimatedValue, collectionAlbums] = await Promise.all([
      albums.countByStatus(scope),
      this.estimateValue(scope),
      albums.findCollectionAlbums(collectionId),
    ]);
    return { ...album, counts, estimatedValue, collectionAlbums };
  }

  async listCards(
    userId: string,
    albumId: string,
    query: ListAlbumCardsQuery,
  ): Promise<Paginated<AlbumCardItem>> {
    const { collectionId } = await this.albumInCollection(userId, albumId);
    const page = await this.deps.albums.findCardsPage({ collectionId, albumId }, query.status, {
      ...toSkipTake(query),
      priceWindow: this.priceWindow(),
    });
    return { items: page.rows.map(toItem), meta: buildPaginationMeta(query, page.total) };
  }

  private async albumInCollection(userId: string, albumId: string) {
    const album = await this.deps.albums.findAlbum(userId, albumId);
    if (!album) throw new CollectionAlbumNotFoundError();
    return album;
  }

  /** A mesma conta do valor da coleção (CCD007): carta sem venda na janela não soma. */
  private async estimateValue(scope: AlbumScope): Promise<string> {
    const cardIds = await this.deps.albums.findOwnedCardIds(scope);
    if (cardIds.length === 0) return formatCents(0);
    const prices = await this.deps.prices.averagePrices(cardIds, this.priceWindow());
    return formatCents(sum(prices.values()));
  }

  private priceWindow(): DateRange {
    const now = this.deps.now();
    return { from: daysBefore(now, AVERAGE_PRICE_DAYS), to: now };
  }
}
