import {
  visibleCardSql,
  visibleCardWhere,
} from '@/domains/catalog/card-options/card-options.module';
import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import { ListingStatus, UserStatus } from '@/generated/prisma/enums';
import { toSkipTake } from '@/shared/utils/pagination';
import { notDeleted } from '@/shared/utils/soft-delete';
import { containsInsensitive } from '@/shared/utils/text-search';

import type { ListPublicListingsQuery, PublicListingsSort } from './public-listings.validator';

const LISTING_ORDER = {
  '-createdAt': [{ createdAt: 'desc' }, { id: 'desc' }],
  price: [{ price: 'asc' }, { id: 'asc' }],
  '-price': [{ price: 'desc' }, { id: 'desc' }],
} satisfies Record<PublicListingsSort, Prisma.ListingOrderByWithRelationInput[]>;

export const publicListingWhere: Prisma.ListingWhereInput = {
  ...notDeleted,
  status: ListingStatus.ACTIVE,
  availableQuantity: { gt: 0 },
  seller: { is: { ...notDeleted, status: UserStatus.ACTIVE } },
  card: { is: visibleCardWhere },
};

export type PublicListingsFilter = Omit<ListPublicListingsQuery, 'categoryId'> & {
  categoryIds?: string[];
};

function categoryWhere(categoryIds?: string[]): Prisma.ListingWhereInput {
  if (!categoryIds) return {};
  return {
    card: {
      is: {
        OR: [
          { categoryId: { in: categoryIds } },
          { categoryId: null, album: { is: { categoryId: { in: categoryIds } } } },
        ],
      },
    },
  };
}

function searchWhere(term?: string): Prisma.ListingWhereInput {
  if (!term) return {};
  return {
    card: {
      is: {
        OR: [
          { name: containsInsensitive(term) },
          { album: { is: { title: containsInsensitive(term) } } },
        ],
      },
    },
  };
}

function filteredWhere(filter: PublicListingsFilter): Prisma.ListingWhereInput {
  const { conditionId, sellerId, minPrice, maxPrice } = filter;
  return {
    AND: [
      publicListingWhere,
      categoryWhere(filter.categoryIds),
      searchWhere(filter.q),
      conditionId ? { conditionId } : {},
      sellerId ? { sellerId } : {},
      { price: { gte: minPrice, lte: maxPrice } },
    ],
  };
}

const publicListingSelect = {
  id: true,
  price: true,
  photos: {
    where: notDeleted,
    select: { url: true },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    take: 1,
  },
  card: {
    select: {
      id: true,
      name: true,
      frontImageUrl: true,
      categoryId: true,
      album: { select: { id: true, title: true, categoryId: true } },
    },
  },
  condition: { select: { id: true, name: true } },
  seller: { select: { id: true, username: true } },
} satisfies Prisma.ListingSelect;

export type PublicListingRecord = Prisma.ListingGetPayload<{
  select: typeof publicListingSelect;
}>;

export interface PublicListingPage {
  items: PublicListingRecord[];
  total: number;
}

export interface MostWantedRecord {
  cardId: string;
  name: string;
  frontImageUrl: string | null;
  categoryId: string | null;
  salesCount: number;
}

export interface PublicListingsRepository {
  findPage(filter: PublicListingsFilter): Promise<PublicListingPage>;
  findMostWanted(since: Date, limit: number): Promise<MostWantedRecord[]>;
}

export class PrismaPublicListingsRepository implements PublicListingsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findPage(filter: PublicListingsFilter): Promise<PublicListingPage> {
    const where = filteredWhere(filter);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.listing.findMany({
        where,
        select: publicListingSelect,
        orderBy: LISTING_ORDER[filter.sort],
        ...toSkipTake(filter),
      }),
      this.prisma.listing.count({ where }),
    ]);
    return { items, total };
  }

  findMostWanted(since: Date, limit: number): Promise<MostWantedRecord[]> {
    return this.prisma.$queryRaw<MostWantedRecord[]>`
      WITH sales AS (
        SELECT l.card_id, SUM(o.quantity)::int AS sales_count
        FROM orders o
        JOIN listings l ON l.id = o.listing_id
        WHERE o.status = 'COMPLETED' AND o.released_at >= ${since} AND o.deleted_at IS NULL
        GROUP BY l.card_id
      )
      SELECT c.id AS "cardId", c.name, c.front_image_url AS "frontImageUrl",
             COALESCE(c.category_id, a.category_id) AS "categoryId", s.sales_count AS "salesCount"
      FROM sales s
      JOIN cards c ON c.id = s.card_id
      LEFT JOIN albums a ON a.id = c.album_id AND a.deleted_at IS NULL
      WHERE ${visibleCardSql('c')}
      ORDER BY s.sales_count DESC, c.name ASC
      LIMIT ${limit}`;
  }
}
