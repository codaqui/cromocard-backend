import type { CategoryRoot, CategoryRootsReader } from '@/domains/catalog/category-roots.service';
import { buildPaginationMeta, type Paginated } from '@/shared/utils/pagination';

import type {
  AlbumSearchCriteria,
  AlbumSearchRecord,
  PublicAlbumsRepository,
} from './public-albums.repository';

export interface AlbumSearchResult {
  id: string;
  title: string;
  category: CategoryRoot | null;
  totalCards: number;
}

const rootOf = (categoryId: string | null, roots: Map<string, CategoryRoot>) =>
  (categoryId && roots.get(categoryId)) || null;

const toAlbumSearchResult = (album: AlbumSearchRecord, roots: Map<string, CategoryRoot>) => ({
  id: album.id,
  title: album.title,
  category: rootOf(album.categoryId, roots),
  totalCards: album._count.cards,
});

export class PublicAlbumsService {
  constructor(
    private readonly repository: PublicAlbumsRepository,
    private readonly categoryRoots: CategoryRootsReader,
  ) {}

  async search(criteria: AlbumSearchCriteria): Promise<Paginated<AlbumSearchResult>> {
    const { items, total } = await this.repository.findPage(criteria);
    const categoryIds = items.flatMap(({ categoryId }) => (categoryId ? [categoryId] : []));
    const roots = await this.categoryRoots.rootsOf(categoryIds);
    return {
      items: items.map((album) => toAlbumSearchResult(album, roots)),
      meta: buildPaginationMeta(criteria, total),
    };
  }
}
