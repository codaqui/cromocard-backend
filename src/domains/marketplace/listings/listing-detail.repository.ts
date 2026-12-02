import { visibleCardWhere } from '@/domains/catalog/card-options/card-options.module';
import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import { UserStatus } from '@/generated/prisma/enums';
import { notDeleted } from '@/shared/utils/soft-delete';

import { primaryAddressSelect } from './seller-location';

const named = { select: { name: true } } as const;

const listingDetailSelect = {
  id: true,
  price: true,
  availableQuantity: true,
  status: true,
  card: {
    select: {
      id: true,
      name: true,
      number: true,
      frontImageUrl: true,
      album: { select: { title: true } },
      category: named,
      rarity: named,
      language: named,
    },
  },
  condition: named,
  seller: { select: { id: true, username: true, addresses: primaryAddressSelect } },
} satisfies Prisma.ListingSelect;

export type ListingDetailRecord = Prisma.ListingGetPayload<{ select: typeof listingDetailSelect }>;

export interface ListingDetailRepository {
  findVisible(id: string): Promise<ListingDetailRecord | null>;
}

export const visibleListingWhere = (id: string): Prisma.ListingWhereInput => ({
  id,
  ...notDeleted,
  seller: { is: { ...notDeleted, status: UserStatus.ACTIVE } },
  card: { is: visibleCardWhere },
});

export class PrismaListingDetailRepository implements ListingDetailRepository {
  constructor(private readonly prisma: PrismaClient) {}

  findVisible(id: string): Promise<ListingDetailRecord | null> {
    return this.prisma.listing.findFirst({
      where: visibleListingWhere(id),
      select: listingDetailSelect,
    });
  }
}
