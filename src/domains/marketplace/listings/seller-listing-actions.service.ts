import { calculatePlatformFee } from '@/domains/marketplace/shared/platform-fee';
import { ListingStatus, OrderStatus } from '@/generated/prisma/enums';
import type { Transaction, TransactionRunner } from '@/lib/transaction';

import { ListingNotFoundError } from './listing-detail.errors';
import type {
  OwnedListingKey,
  SellerListingActionsRepository,
  SellerListingDetailRecord,
} from './seller-listing-actions.repository';
import {
  CardConditionNotFoundError,
  ForeignListingPhotoError,
  ListingHasOpenOrdersError,
  ListingHasPendingOrderError,
  ReactivationAccountRestrictedError,
} from './seller-listings.errors';
import type { SellerListingsRepository } from './seller-listings.repository';
import type { SellerAccounts, SellerListingSummary } from './seller-listings.service';
import { assertCanApply, type SellerListingAction } from './seller-listings.status';
import { isSoldOut } from './seller-listings.tabs';
import type { UpdateListingInput } from './seller-listings.validator';

const OPEN_ORDER_STATUSES: OrderStatus[] = [
  OrderStatus.AWAITING_PAYMENT,
  OrderStatus.PAID,
  OrderStatus.SHIPPED,
  OrderStatus.DELIVERED,
];
const PENDING_ORDER_STATUSES: OrderStatus[] = [OrderStatus.AWAITING_PAYMENT];

export interface SellerListingDetail extends SellerListingSummary {
  description: string | null;
  platformFee: string;
  netAmount: string;
  updatedAt: Date;
  photos: { url: string; sortOrder: number }[];
}

export interface SellerListingActionsDependencies {
  repository: SellerListingActionsRepository;
  conditions: Pick<SellerListingsRepository, 'lockActiveCondition'>;
  sellerAccounts: SellerAccounts;
  isOwnListingPhoto: (url: string, sellerId: string) => boolean;
  runInTransaction: TransactionRunner;
}

type OwnedListingWork<T> = (listing: SellerListingDetailRecord, tx: Transaction) => Promise<T>;

function toSummary(record: SellerListingDetailRecord): SellerListingSummary {
  const { id, status, price, availableQuantity, createdAt, card, condition } = record;
  const listing = { id, status, availableQuantity, createdAt, card, condition };
  return { ...listing, price: price.toFixed(2), soldOut: isSoldOut(listing) };
}

function toDetail(record: SellerListingDetailRecord): SellerListingDetail {
  const summary = toSummary(record);
  const { description, updatedAt, photos } = record;
  return { ...summary, ...calculatePlatformFee(summary.price), description, updatedAt, photos };
}

export class SellerListingActionsService {
  constructor(private readonly deps: SellerListingActionsDependencies) {}

  async getDetail(key: OwnedListingKey): Promise<SellerListingDetail> {
    const listing = await this.deps.repository.findOwned(key);
    if (!listing) throw new ListingNotFoundError();
    return toDetail(listing);
  }

  update(key: OwnedListingKey, input: UpdateListingInput): Promise<SellerListingDetail> {
    return this.withOwnedListing(key, 'EDIT', async (listing, tx) => {
      this.assertAllowedPhotos(key.sellerId, listing, input.photoUrls);
      await this.assertActiveCondition(input.conditionId, tx);
      await this.deps.repository.update(key.listingId, input, tx);
      return toDetail(await this.reload(key, tx));
    });
  }

  remove(key: OwnedListingKey): Promise<void> {
    return this.withOwnedListing(key, 'DELETE', async (_listing, tx) => {
      const { repository } = this.deps;
      if (await repository.countOrders(key.listingId, OPEN_ORDER_STATUSES, tx)) {
        throw new ListingHasOpenOrdersError();
      }
      await repository.softDelete(key.listingId, tx);
    });
  }

  pause(key: OwnedListingKey): Promise<SellerListingSummary> {
    return this.withOwnedListing(key, 'PAUSE', async (_listing, tx) => {
      const { repository } = this.deps;
      if (await repository.countOrders(key.listingId, PENDING_ORDER_STATUSES, tx)) {
        throw new ListingHasPendingOrderError();
      }
      return this.changeStatus(key, ListingStatus.PAUSED, tx);
    });
  }

  reactivate(key: OwnedListingKey): Promise<SellerListingSummary> {
    return this.withOwnedListing(key, 'REACTIVATE', async (_listing, tx) => {
      if (!(await this.deps.sellerAccounts.isReady(key.sellerId))) {
        throw new ReactivationAccountRestrictedError();
      }
      return this.changeStatus(key, ListingStatus.ACTIVE, tx);
    });
  }

  private withOwnedListing<T>(
    key: OwnedListingKey,
    action: SellerListingAction,
    work: OwnedListingWork<T>,
  ): Promise<T> {
    return this.deps.runInTransaction(async (tx) => {
      const listing = await this.deps.repository.lockOwned(key, tx);
      if (!listing) throw new ListingNotFoundError();
      assertCanApply(action, listing.status);
      return work(listing, tx);
    });
  }

  private async changeStatus(
    key: OwnedListingKey,
    status: ListingStatus,
    tx: Transaction,
  ): Promise<SellerListingSummary> {
    await this.deps.repository.setStatus(key.listingId, status, tx);
    return toSummary(await this.reload(key, tx));
  }

  private async reload(key: OwnedListingKey, tx: Transaction): Promise<SellerListingDetailRecord> {
    const listing = await this.deps.repository.findOwned(key, tx);
    if (!listing) throw new ListingNotFoundError();
    return listing;
  }

  private assertAllowedPhotos(
    sellerId: string,
    listing: SellerListingDetailRecord,
    photoUrls: string[] = [],
  ): void {
    const isCurrent = (url: string) => listing.photos.some((photo) => photo.url === url);
    const isAllowed = (url: string) => isCurrent(url) || this.deps.isOwnListingPhoto(url, sellerId);
    if (!photoUrls.every(isAllowed)) throw new ForeignListingPhotoError();
  }

  private async assertActiveCondition(conditionId: string, tx: Transaction): Promise<void> {
    if (!(await this.deps.conditions.lockActiveCondition(conditionId, tx))) {
      throw new CardConditionNotFoundError();
    }
  }
}
