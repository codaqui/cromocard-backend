import { activeCardWhere } from '@/domains/catalog/card-options/active-card';
import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import { AlbumStatus } from '@/generated/prisma/enums';
import { toSkipTake } from '@/shared/utils/pagination';
import { containsInsensitive } from '@/shared/utils/text-search';

import type { SearchCatalogQuery } from './cards.validator';

const named = { select: { id: true, name: true } } as const;

const catalogCardSelect = {
  id: true,
  name: true,
  number: true,
  frontImageUrl: true,
  album: { select: { id: true, title: true } },
  rarity: named,
} satisfies Prisma.CardSelect;

export type CatalogCard = Prisma.CardGetPayload<{ select: typeof catalogCardSelect }>;

export type CatalogSearchFilter = Omit<SearchCatalogQuery, 'categoryId'> & {
  categoryIds?: string[];
};

export interface CatalogSearchRepository {
  findPage(filter: CatalogSearchFilter): Promise<{ items: CatalogCard[]; total: number }>;
}

const termWhere = (q?: string): Prisma.CardWhereInput =>
  q ? { OR: [{ name: containsInsensitive(q) }, { number: containsInsensitive(q) }] } : {};

function categoryWhere(categoryIds?: string[]): Prisma.CardWhereInput {
  if (!categoryIds) return {};
  return {
    OR: [
      { categoryId: { in: categoryIds } },
      { categoryId: null, album: { is: { categoryId: { in: categoryIds } } } },
    ],
  };
}

function catalogWhere(filter: CatalogSearchFilter): Prisma.CardWhereInput {
  const { albumId, rarityId, languageId } = filter;
  return {
    AND: [
      activeCardWhere,
      { OR: [{ albumId: null }, { album: { is: { status: AlbumStatus.ACTIVE } } }] },
      termWhere(filter.q),
      categoryWhere(filter.categoryIds),
      { albumId, rarityId, languageId },
    ],
  };
}

export class PrismaCatalogSearchRepository implements CatalogSearchRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findPage(filter: CatalogSearchFilter) {
    const where = catalogWhere(filter);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.card.findMany({
        where,
        select: catalogCardSelect,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        ...toSkipTake(filter),
      }),
      this.prisma.card.count({ where }),
    ]);
    return { items, total };
  }
}
