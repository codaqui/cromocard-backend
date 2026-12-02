import { buildPaginationMeta, type Paginated, toSkipTake } from '@/shared/utils/pagination';

import { CollectionAlbumNotFoundError } from './collection.errors';
import type {
  AlbumScope,
  AlbumCardCounts,
  AlbumCardRow,
  AlbumCardsFilter,
  CollectionAlbumDetailRepository,
  CollectionAlbumOption,
  CollectionAlbumRecord,
} from './collection-album-detail.repository';
import type { ListAlbumCardsQuery } from './collection-album-detail.validator';
import {
  averagePriceWindow,
  estimatedValueOf,
  formatCents,
  ownedCardPrices,
} from './collection-album-prices';
import type { CollectionPrices } from './collection-prices';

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

const toReais = (cents: number | null) => (cents === null ? null : formatCents(cents));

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
    const filter = filterOf(query);
    const page = await this.deps.albums.findCardsPage({ collectionId, albumId }, filter, {
      ...toSkipTake(query),
      priceWindow: averagePriceWindow(this.deps.now()),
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
    const window = averagePriceWindow(this.deps.now());
    return estimatedValueOf(await ownedCardPrices(this.deps, scope, window));
  }
}
