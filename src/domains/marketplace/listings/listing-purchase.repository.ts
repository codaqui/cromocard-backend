import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import { ListingStatus } from '@/generated/prisma/enums';
import type { Transaction } from '@/lib/transaction';
import { notDeleted } from '@/shared/utils/soft-delete';

import { visibleListingWhere } from './listing-detail.repository';

const purchaseSelect = {
  id: true,
  sellerId: true,
  status: true,
  availableQuantity: true,
  price: true,
  card: {
    select: {
      id: true,
      name: true,
      number: true,
      frontImageUrl: true,
      album: { select: { title: true } },
    },
  },
  condition: { select: { name: true } },
  seller: {
    select: {
      id: true,
      username: true,
      addresses: {
        where: { isPrimary: true, ...notDeleted },
        select: { zipCode: true, city: true, state: true },
        take: 1,
      },
    },
  },
} satisfies Prisma.ListingSelect;

export type PurchaseListingRecord = Prisma.ListingGetPayload<{ select: typeof purchaseSelect }>;

export interface ListingPurchaseRepository {
  findForPurchase(id: string): Promise<PurchaseListingRecord | null>;
  reserve(tx: Transaction, id: string): Promise<boolean>;
  release(tx: Transaction, id: string): Promise<void>;
}

export class PrismaListingPurchaseRepository implements ListingPurchaseRepository {
  constructor(private readonly prisma: PrismaClient) {}

  findForPurchase(id: string): Promise<PurchaseListingRecord | null> {
    return this.prisma.listing.findFirst({
      where: visibleListingWhere(id),
      select: purchaseSelect,
    });
  }

  async reserve(tx: Transaction, id: string): Promise<boolean> {
    const { count } = await tx.listing.updateMany({
      where: { id, status: ListingStatus.ACTIVE, availableQuantity: { gt: 0 }, ...notDeleted },
      data: { availableQuantity: { decrement: 1 } },
    });
    return count === 1;
  }

  async release(tx: Transaction, id: string): Promise<void> {
    await tx.listing.update({ where: { id }, data: { availableQuantity: { increment: 1 } } });
  }
}
