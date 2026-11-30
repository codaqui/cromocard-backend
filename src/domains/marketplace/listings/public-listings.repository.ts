import { Prisma, type PrismaClient } from '@/generated/prisma/client';
import { CardStatus, ListingStatus, UserStatus } from '@/generated/prisma/enums';
import { toSkipTake } from '@/shared/utils/pagination';
import { notDeleted } from '@/shared/utils/soft-delete';

import type { ListPublicListingsQuery } from './public-listings.validator';

const LISTING_ORDER = {
  '-createdAt': [{ createdAt: 'desc' }, { id: 'desc' }],
} satisfies Record<ListPublicListingsQuery['sort'], Prisma.ListingOrderByWithRelationInput[]>;

const publicListingWhere: Prisma.ListingWhereInput = {
  ...notDeleted,
  status: ListingStatus.ACTIVE,
  availableQuantity: { gt: 0 },
  seller: { is: { ...notDeleted, status: UserStatus.ACTIVE } },
  card: { is: { ...notDeleted, status: CardStatus.ACTIVE } },
};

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

export interface RootCategory {
  id: string;
  name: string;
}

export interface PublicListingsRepository {
  findRecent(query: ListPublicListingsQuery): Promise<PublicListingPage>;
  findMostWanted(since: Date, limit: number): Promise<MostWantedRecord[]>;
  findRootCategories(categoryIds: string[]): Promise<Map<string, RootCategory>>;
}

interface RootCategoryRow {
  categoryId: string;
  rootId: string;
  rootName: string;
}

export class PrismaPublicListingsRepository implements PublicListingsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findRecent(query: ListPublicListingsQuery): Promise<PublicListingPage> {
    const [items, total] = await this.prisma.$transaction([
      this.prisma.listing.findMany({
        where: publicListingWhere,
        select: publicListingSelect,
        orderBy: LISTING_ORDER[query.sort],
        ...toSkipTake(query),
      }),
      this.prisma.listing.count({ where: publicListingWhere }),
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
      LEFT JOIN albums a ON a.id = c.album_id
      WHERE c.deleted_at IS NULL AND c.status = 'ACTIVE'
      ORDER BY s.sales_count DESC, c.name ASC
      LIMIT ${limit}`;
  }

  async findRootCategories(categoryIds: string[]): Promise<Map<string, RootCategory>> {
    if (categoryIds.length === 0) return new Map();
    const rows = await this.prisma.$queryRaw<RootCategoryRow[]>`
      WITH RECURSIVE chain AS (
        SELECT id AS category_id, id, parent_category_id, name
        FROM categories
        WHERE id IN (${Prisma.join(categoryIds)})
        UNION ALL
        SELECT chain.category_id, p.id, p.parent_category_id, p.name
        FROM chain
        JOIN categories p ON p.id = chain.parent_category_id
      )
      SELECT category_id AS "categoryId", id AS "rootId", name AS "rootName"
      FROM chain
      WHERE parent_category_id IS NULL`;
    return new Map(
      rows.map(({ categoryId, rootId, rootName }) => [categoryId, { id: rootId, name: rootName }]),
    );
  }
}
