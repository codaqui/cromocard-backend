import { ListingStatus } from '@/generated/prisma/enums';

import { InvalidListingStatusError } from './seller-listings.errors';

export type SellerListingAction = 'EDIT' | 'DELETE' | 'PAUSE' | 'REACTIVATE';

const ALLOWED_STATUSES: Record<SellerListingAction, readonly ListingStatus[]> = {
  EDIT: [ListingStatus.ACTIVE, ListingStatus.PAUSED],
  DELETE: [ListingStatus.ACTIVE, ListingStatus.PAUSED],
  PAUSE: [ListingStatus.ACTIVE],
  REACTIVATE: [ListingStatus.PAUSED],
};

export function canApply(action: SellerListingAction, status: ListingStatus): boolean {
  return ALLOWED_STATUSES[action].includes(status);
}

export function assertCanApply(action: SellerListingAction, status: ListingStatus): void {
  if (!canApply(action, status)) throw new InvalidListingStatusError();
}
