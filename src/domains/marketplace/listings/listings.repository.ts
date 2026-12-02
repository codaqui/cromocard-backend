import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import { ListingStatus, UserStatus } from '@/generated/prisma/enums';
import { notDeleted } from '@/shared/utils/soft-delete';
import { toSkipTake } from '@/shared/utils/pagination';

import type { ListCardListingsQuery } from './listings.validator';
import { primaryAddressSelect, type SellerLocation } from './seller-location';

const LISTING_ORDER = {
  price: [{ price: 'asc' }, { createdAt: 'asc' }],
} satisfies Record<ListCardListingsQuery['sort'], Prisma.ListingOrderByWithRelationInput[]>;

export interface ListingSummaryRecord {
  id: string;
  price: Prisma.Decimal;
  condition: { name: string } | null;
  seller: { id: string; username: string | null; addresses: SellerLocation[] };
}

export interface CardListingsSummaryRecord {
  activeCount: number;
  lowestPrice: Prisma.Decimal | null;
}

export interface CardLowestPriceRecord {
  cardId: string;
  lowestPrice: Prisma.Decimal | null;
}

export interface ListingSummaryPage {
  items: ListingSummaryRecord[];
  total: number;
}

export interface ListingsRepository {
  findAvailableByCard(cardId: string, query: ListCardListingsQuery): Promise<ListingSummaryPage>;
  summarizeAvailableByCard(cardId: string): Promise<CardListingsSummaryRecord>;
  findLowestPricesByCards(cardIds: string[]): Promise<CardLowestPriceRecord[]>;
}

function availableOf(
  cardId: string | Prisma.UuidFilter,
  excludeListingId?: string,
): Prisma.ListingWhereInput {
  return {
    cardId,
    ...notDeleted,
    status: ListingStatus.ACTIVE,
    availableQuantity: { gt: 0 },
    seller: { is: { ...notDeleted, status: UserStatus.ACTIVE } },
    ...(excludeListingId ? { id: { not: excludeListingId } } : {}),
  };
}

const summarySelect = {
  id: true,
  price: true,
  condition: { select: { name: true } },
  seller: { select: { id: true, username: true, addresses: primaryAddressSelect } },
} satisfies Prisma.ListingSelect;

export class PrismaListingsRepository implements ListingsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findAvailableByCard(
    cardId: string,
    query: ListCardListingsQuery,
  ): Promise<ListingSummaryPage> {
    const where = availableOf(cardId, query.excludeListingId);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.listing.findMany({
        where,
        select: summarySelect,
        orderBy: LISTING_ORDER[query.sort],
        ...toSkipTake(query),
      }),
      this.prisma.listing.count({ where }),
    ]);
    return { items, total };
  }

  async summarizeAvailableByCard(cardId: string): Promise<CardListingsSummaryRecord> {
    const result = await this.prisma.listing.aggregate({
      where: availableOf(cardId),
      _count: { _all: true },
      _min: { price: true },
    });
    return { activeCount: result._count._all, lowestPrice: result._min.price };
  }

  async findLowestPricesByCards(cardIds: string[]): Promise<CardLowestPriceRecord[]> {
    if (cardIds.length === 0) return [];
    const groups = await this.prisma.listing.groupBy({
      by: ['cardId'],
      where: availableOf({ in: cardIds }),
      _min: { price: true },
    });
    return groups.map(({ cardId, _min }) => ({ cardId, lowestPrice: _min.price }));
  }
}
