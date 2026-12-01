import { ListingStatus } from '@/generated/prisma/enums';

import type { SellerListingTab } from './seller-listings.validator';

export type ListingStock = 'IN_STOCK' | 'OUT_OF_STOCK' | 'ANY';

export interface SellerListingsFilter {
  statuses: ListingStatus[];
  stock: ListingStock;
  createdSince?: Date;
}

const TAB_FILTERS: Record<SellerListingTab | 'ALL', SellerListingsFilter> = {
  ACTIVE: { statuses: [ListingStatus.ACTIVE], stock: 'IN_STOCK' },
  PAUSED: { statuses: [ListingStatus.PAUSED], stock: 'ANY' },
  SOLD_OUT: { statuses: [ListingStatus.ACTIVE], stock: 'OUT_OF_STOCK' },
  ALL: { statuses: [ListingStatus.ACTIVE, ListingStatus.PAUSED], stock: 'ANY' },
};

export function filterForTab(tab?: SellerListingTab): SellerListingsFilter {
  return TAB_FILTERS[tab ?? 'ALL'];
}

export function isSoldOut(listing: { status: ListingStatus; availableQuantity: number }): boolean {
  return listing.status === ListingStatus.ACTIVE && listing.availableQuantity === 0;
}
