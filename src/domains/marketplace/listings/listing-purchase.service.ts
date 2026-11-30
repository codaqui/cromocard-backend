import type { Transaction } from '@/lib/transaction';

import { assertPurchasable } from './listing-availability';
import { ListingNotFoundError, ListingUnavailableError } from './listing-detail.errors';
import type {
  ListingPurchaseRepository,
  PurchaseListingRecord,
} from './listing-purchase.repository';

export type PurchaseListing = PurchaseListingRecord;

export class ListingPurchaseService {
  constructor(private readonly repository: ListingPurchaseRepository) {}

  async findPurchasable(listingId: string, buyerId: string): Promise<PurchaseListing> {
    const listing = await this.repository.findForPurchase(listingId);
    if (!listing) throw new ListingNotFoundError();
    assertPurchasable(listing, buyerId);
    return listing;
  }

  async reserve(tx: Transaction, listingId: string): Promise<void> {
    if (!(await this.repository.reserve(tx, listingId))) throw new ListingUnavailableError();
  }

  release(tx: Transaction, listingId: string): Promise<void> {
    return this.repository.release(tx, listingId);
  }
}
