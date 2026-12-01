import { AlbumNotFoundError } from '@/domains/catalog/catalog.errors';
import type { CategoryRoot, CategoryRootsReader } from '@/domains/catalog/category-roots.service';
import {
  buildPaginationMeta,
  type Paginated,
  type PaginationQuery,
} from '@/shared/utils/pagination';

import type {
  AlbumCard,
  AlbumDetailRecord,
  AlbumOption,
  AlbumSearchCriteria,
  AlbumSearchRecord,
  PublicAlbumsRepository,
} from './public-albums.repository';
import type { ListAlbumCardsQuery } from './public-albums.validator';

export interface AlbumSearchResult {
  id: string;
  title: string;
  category: CategoryRoot | null;
  totalCards: number;
}

export interface AlbumDetail extends AlbumSearchResult {
  description: string | null;
  coverUrl: string | null;
  year: number | null;
}

type Roots = Map<string, CategoryRoot>;

const rootOf = (categoryId: string | null, roots: Roots) =>
  (categoryId && roots.get(categoryId)) || null;

const toAlbumSearchResult = (album: AlbumSearchRecord, roots: Roots): AlbumSearchResult => ({
  id: album.id,
  title: album.title,
  category: rootOf(album.categoryId, roots),
  totalCards: album._count.cards,
});

const toAlbumDetail = (album: AlbumDetailRecord, roots: Roots): AlbumDetail => ({
  ...toAlbumSearchResult(album, roots),
  description: album.description,
  coverUrl: album.coverUrl,
  year: album.year,
});

const categoryIdsOf = (albums: { categoryId: string | null }[]) =>
  albums.flatMap(({ categoryId }) => (categoryId ? [categoryId] : []));

export class PublicAlbumsService {
  constructor(
    private readonly repository: PublicAlbumsRepository,
    private readonly categoryRoots: CategoryRootsReader,
  ) {}

  async search(criteria: AlbumSearchCriteria): Promise<Paginated<AlbumSearchResult>> {
    const { items, total } = await this.repository.findPage(criteria);
    const roots = await this.categoryRoots.rootsOf(categoryIdsOf(items));
    return {
      items: items.map((album) => toAlbumSearchResult(album, roots)),
      meta: buildPaginationMeta(criteria, total),
    };
  }

  async listOptions(query: PaginationQuery): Promise<Paginated<AlbumOption>> {
    const { items, total } = await this.repository.findOptions(query);
    return { items, meta: buildPaginationMeta(query, total) };
  }

  async getById(id: string): Promise<AlbumDetail> {
    const album = await this.repository.findById(id);
    if (!album) throw new AlbumNotFoundError();
    return toAlbumDetail(album, await this.categoryRoots.rootsOf(categoryIdsOf([album])));
  }

  async listCards(albumId: string, query: ListAlbumCardsQuery): Promise<Paginated<AlbumCard>> {
    if (!(await this.repository.findById(albumId))) throw new AlbumNotFoundError();
    const { items, total } = await this.repository.findCards(albumId, query);
    return { items, meta: buildPaginationMeta(query, total) };
  }
}
