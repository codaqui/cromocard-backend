import type { CategorySubtreeReader } from '@/domains/catalog/category-roots.service';
import { buildPaginationMeta, type Paginated } from '@/shared/utils/pagination';

import type { SearchCatalogQuery } from './cards.validator';
import type {
  CatalogCard,
  CatalogSearchFilter,
  CatalogSearchRepository,
} from './catalog-search.repository';

export type { CatalogCard } from './catalog-search.repository';

export class CatalogSearchService {
  constructor(
    private readonly repository: CatalogSearchRepository,
    private readonly categories: CategorySubtreeReader,
  ) {}

  async search(query: SearchCatalogQuery): Promise<Paginated<CatalogCard>> {
    const { items, total } = await this.repository.findPage(await this.filterOf(query));
    return { items, meta: buildPaginationMeta(query, total) };
  }

  private async filterOf({
    categoryId,
    ...rest
  }: SearchCatalogQuery): Promise<CatalogSearchFilter> {
    if (!categoryId) return rest;
    return { ...rest, categoryIds: await this.categories.subtreeOf(categoryId) };
  }
}
