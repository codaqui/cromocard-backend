import { Prisma, type PrismaClient } from '@/generated/prisma/client';

export interface CategoryRoot {
  id: string;
  name: string;
}

export interface CategoryRootRecord {
  categoryId: string;
  rootId: string;
  rootName: string;
}

export interface CategoryRootsRepository {
  findRoots(categoryIds: string[]): Promise<CategoryRootRecord[]>;
}

export class PrismaCategoryRootsRepository implements CategoryRootsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  findRoots(categoryIds: string[]): Promise<CategoryRootRecord[]> {
    return this.prisma.$queryRaw<CategoryRootRecord[]>`
      WITH RECURSIVE chain AS (
        SELECT id AS category_id, id, parent_category_id, name, deleted_at
        FROM categories
        WHERE id IN (${Prisma.join(categoryIds)})
        UNION ALL
        SELECT chain.category_id, p.id, p.parent_category_id, p.name, p.deleted_at
        FROM chain
        JOIN categories p ON p.id = chain.parent_category_id
      )
      SELECT category_id AS "categoryId", id AS "rootId", name AS "rootName"
      FROM chain
      WHERE parent_category_id IS NULL AND deleted_at IS NULL`;
  }
}
