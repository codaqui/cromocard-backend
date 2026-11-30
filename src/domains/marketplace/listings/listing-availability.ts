import { ListingStatus } from '@/generated/prisma/enums';

import { ListingUnavailableError, OwnListingError } from './listing-detail.errors';

export type ListingAvailability = 'AVAILABLE' | 'UNAVAILABLE';

export interface AvailabilityFacts {
  status: ListingStatus;
  availableQuantity: number;
  sellerId: string;
}

export function availabilityOf({
  status,
  availableQuantity,
}: AvailabilityFacts): ListingAvailability {
  return status === ListingStatus.ACTIVE && availableQuantity > 0 ? 'AVAILABLE' : 'UNAVAILABLE';
}

export function assertPurchasable(listing: AvailabilityFacts, buyerId: string): void {
  if (listing.sellerId === buyerId) throw new OwnListingError();
  if (availabilityOf(listing) === 'UNAVAILABLE') throw new ListingUnavailableError();
}
