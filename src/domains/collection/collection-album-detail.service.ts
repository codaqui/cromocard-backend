import { buildPaginationMeta, type Paginated, toSkipTake } from '@/shared/utils/pagination';
import { type DateRange, daysBefore } from '@/shared/utils/time-zone';

import { CollectionAlbumNotFoundError } from './collection.errors';
import type {
  AlbumCardCounts,
  AlbumCardRow,
  AlbumCardsFilter,
  CollectionAlbumDetailRepository,
  CollectionAlbumOption,
  CollectionAlbumRecord,
} from './collection-album-detail.repository';
import type { ListAlbumCardsQuery } from './collection-album-detail.validator';

export const AVERAGE_PRICE_DAYS = 30;
const CENTS_PER_REAL = 100;

export interface CollectionAlbumDetailServiceDeps {
  albums: CollectionAlbumDetailRepository;
  now: () => Date;
}

export interface CollectionAlbumDetail extends Omit<CollectionAlbumRecord, 'collectionId'> {
  counts: AlbumCardCounts;
  collectionAlbums: CollectionAlbumOption[];
}

export interface AlbumCardItem extends Omit<AlbumCardRow, 'averageCents'> {
  averagePrice: string | null;
}

const toReais = (cents: number | null) =>
  cents === null ? null : (cents / CENTS_PER_REAL).toFixed(2);

const filterOf = ({
  status,
  categoryId,
  q,
  number,
  rarityId,
  languageId,
}: ListAlbumCardsQuery): AlbumCardsFilter => ({
  status,
  categoryId,
  q,
  number,
  rarityId,
  languageId,
});

const toItem = ({ averageCents, ...row }: AlbumCardRow): AlbumCardItem => ({
  ...row,
  averagePrice: toReais(averageCents),
});

export class CollectionAlbumDetailService {
  constructor(private readonly deps: CollectionAlbumDetailServiceDeps) {}

  async getAlbum(userId: string, albumId: string): Promise<CollectionAlbumDetail> {
    const { collectionId, ...album } = await this.albumInCollection(userId, albumId);
    const { albums } = this.deps;
    const [counts, collectionAlbums] = await Promise.all([
      albums.countByStatus({ collectionId, albumId }),
      albums.findCollectionAlbums(collectionId),
    ]);
    return { ...album, counts, collectionAlbums };
  }

  async listCards(
    userId: string,
    albumId: string,
    query: ListAlbumCardsQuery,
  ): Promise<Paginated<AlbumCardItem>> {
    const { collectionId } = await this.albumInCollection(userId, albumId);
    const filter = filterOf(query);
    const page = await this.deps.albums.findCardsPage({ collectionId, albumId }, filter, {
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

  private priceWindow(): DateRange {
    const now = this.deps.now();
    return { from: daysBefore(now, AVERAGE_PRICE_DAYS), to: now };
  }
}
