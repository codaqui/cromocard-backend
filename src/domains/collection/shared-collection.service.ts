import type { CollectionCardStatus } from '@/generated/prisma/enums';
import {
  buildPaginationMeta,
  type Paginated,
  type PaginationQuery,
  toSkipTake,
} from '@/shared/utils/pagination';

import type {
  CollectionAlbumRow,
  CollectionAlbumsRepository,
} from './collection-albums.repository';
import type { CollectionCardsRepository, PricedCardRow } from './collection-cards.repository';
import { recentPriceWindow } from './collection-prices';
import type {
  CollectionSharingRepository,
  PublicCollection,
  PublicOwner,
} from './collection-sharing.repository';
import { ProfileNotFoundError, SharedCollectionNotFoundError } from './collection.errors';
import type { CollectionRepository } from './collection.repository';

export interface SharedCollectionServiceDeps {
  sharing: Pick<CollectionSharingRepository, 'findPublicOwner'>;
  collections: Pick<CollectionRepository, 'countMarksByAlbum'>;
  albums: Pick<CollectionAlbumsRepository, 'findAlbums'>;
  cards: Pick<CollectionCardsRepository, 'findPage'>;
  now: () => Date;
}

export interface SharedAlbum {
  albumId: string;
  title: string;
  coverUrl: string | null;
  totalCards: number;
  ownedCards: number;
  progressPercentage: number;
}

export interface SharedCollection {
  owner: { id: string; username: string };
  isPublic: boolean;
  albums: SharedAlbum[];
}

export interface SharedCard {
  cardId: string;
  name: string;
  frontImageUrl: string | null;
  status: CollectionCardStatus;
  quantity: number;
}

const toSharedAlbum = (
  { albumId, album, progressPercentage }: CollectionAlbumRow,
  ownedCards: number,
) => ({
  albumId,
  title: album.title,
  coverUrl: album.coverUrl,
  totalCards: album.totalCards,
  ownedCards,
  progressPercentage: progressPercentage.toNumber(),
});

const toSharedCard = ({ cardId, name, frontImageUrl, status, quantity }: PricedCardRow) => ({
  cardId,
  name,
  frontImageUrl,
  status,
  quantity,
});

/** A página pública `/u/<nome de usuário>`: o perfil sempre, os álbuns só com a coleção pública (R9, L12). */
export class SharedCollectionService {
  constructor(private readonly deps: SharedCollectionServiceDeps) {}

  async getSharedCollection(username: string): Promise<SharedCollection> {
    const { id, collection } = await this.ownerOf(username);
    const owner = { id, username };
    if (!isPublic(collection)) return { owner, isPublic: false, albums: [] };
    return { owner, isPublic: true, albums: await this.albumsOf(collection.id) };
  }

  async listAlbumCards(
    username: string,
    albumId: string,
    query: PaginationQuery,
  ): Promise<Paginated<SharedCard>> {
    const collectionId = await this.publicCollectionIdOf(username);
    const window = recentPriceWindow(this.deps.now());
    const page = { ...toSkipTake(query), priceWindow: window };
    const { rows, total } = await this.deps.cards.findPage(collectionId, { albumId }, page);
    return { items: rows.map(toSharedCard), meta: buildPaginationMeta(query, total) };
  }

  private async ownerOf(username: string): Promise<PublicOwner> {
    const owner = await this.deps.sharing.findPublicOwner(username);
    if (!owner) throw new ProfileNotFoundError();
    return owner;
  }

  private async publicCollectionIdOf(username: string): Promise<string> {
    const { collection } = await this.ownerOf(username);
    if (!isPublic(collection)) throw new SharedCollectionNotFoundError();
    return collection.id;
  }

  private async albumsOf(collectionId: string): Promise<SharedAlbum[]> {
    const [rows, marks] = await Promise.all([
      this.deps.albums.findAlbums(collectionId),
      this.deps.collections.countMarksByAlbum(collectionId),
    ]);
    const owned = new Map(marks.map((mark) => [mark.albumId, mark.owned]));
    return rows.map((row) => toSharedAlbum(row, owned.get(row.albumId) ?? 0));
  }
}

function isPublic(collection: PublicCollection | null): collection is PublicCollection {
  return collection?.isPublic === true;
}
