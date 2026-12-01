import type { CategoryRoot, CategoryRootsRepository } from './category-roots.repository';

export type { CategoryRoot } from './category-roots.repository';

export interface CategoryRootsReader {
  rootsOf(categoryIds: string[]): Promise<Map<string, CategoryRoot>>;
}

export class CategoryRootsService implements CategoryRootsReader {
  constructor(private readonly repository: CategoryRootsRepository) {}

  async rootsOf(categoryIds: string[]): Promise<Map<string, CategoryRoot>> {
    const unique = [...new Set(categoryIds)];
    if (unique.length === 0) return new Map();
    const records = await this.repository.findRoots(unique);
    return new Map(
      records.map(({ categoryId, rootId, rootName }) => [
        categoryId,
        { id: rootId, name: rootName },
      ]),
    );
  }
}
