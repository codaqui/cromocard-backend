import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import { activeCardWhere } from '@/domains/catalog/card-options/card-options.module';
import type { Transaction } from '@/lib/transaction';
import { toSkipTake } from '@/shared/utils/pagination';
import { notDeleted } from '@/shared/utils/soft-delete';

import type { ListingStock, SellerListingsFilter } from './seller-listings.tabs';
import type {
  CreateListingInput,
  ListSellerListingsQuery,
  SellerListingSort,
} from './seller-listings.validator';

const sellerListingSelect = {
  id: true,
  status: true,
  price: true,
  availableQuantity: true,
  createdAt: true,
  card: {
    select: { id: true, name: true, frontImageUrl: true, album: { select: { title: true } } },
  },
  condition: { select: { id: true, name: true } },
} satisfies Prisma.ListingSelect;

export type SellerListingRecord = Prisma.ListingGetPayload<{
  select: typeof sellerListingSelect;
}>;

export interface SellerListingRecordPage {
  items: SellerListingRecord[];
  total: number;
}

const STOCK_WHERE: Record<ListingStock, Prisma.ListingWhereInput> = {
  IN_STOCK: { availableQuantity: { gt: 0 } },
  OUT_OF_STOCK: { availableQuantity: 0 },
  ANY: {},
};

const SELLER_LISTING_ORDER = {
  '-createdAt': [{ createdAt: 'desc' }, { id: 'desc' }],
  price: [{ price: 'asc' }, { id: 'asc' }],
  '-price': [{ price: 'desc' }, { id: 'asc' }],
} satisfies Record<SellerListingSort, Prisma.ListingOrderByWithRelationInput[]>;

function searchWhere(q?: string): Prisma.ListingWhereInput {
  if (!q) return {};

  const contains = { contains: q, mode: 'insensitive' } as const;
  return { card: { OR: [{ name: contains }, { album: { is: { title: contains } } }] } };
}

function sellerListingsWhere(
  sellerId: string,
  { statuses, stock, createdSince }: SellerListingsFilter,
  q?: string,
): Prisma.ListingWhereInput {
  return {
    sellerId,
    ...notDeleted,
    status: { in: statuses },
    ...STOCK_WHERE[stock],
    ...(createdSince && { createdAt: { gte: createdSince } }),
    ...searchWhere(q),
  };
}

const createdListingSelect = {
  id: true,
  status: true,
  price: true,
  availableQuantity: true,
  description: true,
  card: { select: { id: true, name: true } },
  condition: { select: { id: true, name: true } },
  photos: { select: { url: true, sortOrder: true }, orderBy: { sortOrder: 'asc' } },
} satisfies Prisma.ListingSelect;

export type CreatedListing = Prisma.ListingGetPayload<{ select: typeof createdListingSelect }>;

export interface NewListing extends CreateListingInput {
  sellerId: string;
}

export interface SellerListingsRepository {
  lockActiveCard(cardId: string, tx: Transaction): Promise<boolean>;
  lockActiveCondition(conditionId: string, tx: Transaction): Promise<boolean>;
  create(listing: NewListing, tx: Transaction): Promise<CreatedListing>;
  findPageBySeller(
    sellerId: string,
    filter: SellerListingsFilter,
    query: ListSellerListingsQuery,
  ): Promise<SellerListingRecordPage>;
  countBySeller(sellerId: string, filter: SellerListingsFilter): Promise<number>;
}

const toPhotoData = (url: string, sortOrder: number) => ({ url, sortOrder });

export class PrismaSellerListingsRepository implements SellerListingsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findPageBySeller(
    sellerId: string,
    filter: SellerListingsFilter,
    { q, sort, ...page }: ListSellerListingsQuery,
  ): Promise<SellerListingRecordPage> {
    const where = sellerListingsWhere(sellerId, filter, q);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.listing.findMany({
        where,
        select: sellerListingSelect,
        orderBy: SELLER_LISTING_ORDER[sort],
        ...toSkipTake(page),
      }),
      this.prisma.listing.count({ where }),
    ]);
    return { items, total };
  }

  countBySeller(sellerId: string, filter: SellerListingsFilter): Promise<number> {
    return this.prisma.listing.count({ where: sellerListingsWhere(sellerId, filter) });
  }

  async lockActiveCard(cardId: string, tx: Transaction): Promise<boolean> {
    await tx.$executeRaw`SELECT 1 FROM cards WHERE id = ${cardId}::uuid FOR SHARE`;
    return (await tx.card.count({ where: { id: cardId, ...activeCardWhere } })) > 0;
  }

  async lockActiveCondition(conditionId: string, tx: Transaction): Promise<boolean> {
    await tx.$executeRaw`SELECT 1 FROM card_conditions WHERE id = ${conditionId}::uuid FOR SHARE`;
    return (await tx.cardCondition.count({ where: { id: conditionId, ...notDeleted } })) > 0;
  }

  create({ photoUrls, ...listing }: NewListing, tx: Transaction): Promise<CreatedListing> {
    return tx.listing.create({
      data: { ...listing, photos: { create: photoUrls.map(toPhotoData) } },
      select: createdListingSelect,
    });
  }
}
