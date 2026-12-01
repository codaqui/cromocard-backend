import type { AlbumValuesInCents, CollectionPrices } from './collection-prices';
import { recentPriceWindow } from './collection-prices';
import type {
  CollectionAlbumRow,
  CollectionAlbumsRepository,
} from './collection-albums.repository';
import { CollectionAlbumNotFoundError } from './collection.errors';
import type { AlbumMarks, CollectionRepository } from './collection.repository';
import { formatCents } from './collection.service';
import type { AlbumsSort } from './collection.validator';

export interface CollectionAlbumsServiceDeps {
  collections: Pick<CollectionRepository, 'findOrCreateByUserId' | 'countMarksByAlbum'>;
  albums: CollectionAlbumsRepository;
  prices: Pick<CollectionPrices, 'averagePricesByAlbum'>;
  now: () => Date;
}

export interface CollectionAlbumItem {
  albumId: string;
  title: string;
  coverUrl: string | null;
  publisher: string | null;
  description: string | null;
  year: number | null;
  category: { id: string; name: string } | null;
  totalCards: number;
  ownedCards: number;
  missingCards: number;
  extraCopies: number;
  progressPercentage: number;
  estimatedValue: string;
}

interface SortableAlbum {
  item: CollectionAlbumItem;
  addedAt: Date;
}

const NO_MARKS = { owned: 0, extraCopies: 0 };
const byName = new Intl.Collator('pt-BR', { sensitivity: 'base' });

const compareName = (first: SortableAlbum, second: SortableAlbum) =>
  byName.compare(first.item.title, second.item.title);

const sorters: Record<AlbumsSort, (first: SortableAlbum, second: SortableAlbum) => number> = {
  recent: (first, second) => second.addedAt.getTime() - first.addedAt.getTime(),
  progress: (first, second) =>
    second.item.progressPercentage - first.item.progressPercentage || compareName(first, second),
  name: compareName,
};

interface AlbumFacts {
  marks: Map<string, AlbumMarks>;
  values: AlbumValuesInCents;
}

function itemOf(row: CollectionAlbumRow, { marks, values }: AlbumFacts): CollectionAlbumItem {
  const { album, albumId } = row;
  const { owned, extraCopies } = marks.get(albumId) ?? NO_MARKS;
  return {
    albumId,
    title: album.title,
    coverUrl: album.coverUrl,
    publisher: album.publisher,
    description: album.description,
    year: album.year,
    category: album.category,
    totalCards: album.totalCards,
    ownedCards: owned,
    missingCards: Math.max(album.totalCards - owned, 0),
    extraCopies,
    progressPercentage: row.progressPercentage.toNumber(),
    estimatedValue: formatCents(values.get(albumId) ?? 0),
  };
}

export class CollectionAlbumsService {
  constructor(private readonly deps: CollectionAlbumsServiceDeps) {}

  async listAlbums(userId: string, sort: AlbumsSort): Promise<CollectionAlbumItem[]> {
    const { collections, albums, prices, now } = this.deps;
    const { id } = await collections.findOrCreateByUserId(userId);
    const [rows, marks, values] = await Promise.all([
      albums.findAlbums(id),
      collections.countMarksByAlbum(id),
      prices.averagePricesByAlbum(id, recentPriceWindow(now())),
    ]);
    const facts = { marks: new Map(marks.map((mark) => [mark.albumId, mark])), values };
    return rows
      .map((row) => ({ item: itemOf(row, facts), addedAt: row.createdAt }))
      .sort(sorters[sort])
      .map(({ item }) => item);
  }

  async removeAlbum(userId: string, albumId: string): Promise<void> {
    const { collections, albums, now } = this.deps;
    const { id } = await collections.findOrCreateByUserId(userId);
    const removed = await albums.removeAlbum({ collectionId: id, albumId, removedAt: now() });
    if (!removed) throw new CollectionAlbumNotFoundError();
  }
}
