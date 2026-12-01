import { calculatePlatformFee } from '@/domains/marketplace/shared/platform-fee';
import type { Transaction, TransactionRunner } from '@/lib/transaction';
import { buildPaginationMeta, type PaginationMeta } from '@/shared/utils/pagination';

import {
  CardConditionNotFoundError,
  ForeignListingPhotoError,
  ListingCardNotFoundError,
  PrimaryAddressRequiredError,
  StripeAccountNotReadyError,
} from './seller-listings.errors';
import type {
  CreatedListing,
  SellerListingRecord,
  SellerListingsRepository,
} from './seller-listings.repository';
import { filterForTab, isSoldOut } from './seller-listings.tabs';
import type { CreateListingInput, ListSellerListingsQuery } from './seller-listings.validator';

const RECENT_LISTINGS_DAYS = 7;
const DAY_IN_MS = 24 * 60 * 60 * 1000;

export interface SellerListingSummary extends Omit<SellerListingRecord, 'price'> {
  price: string;
  soldOut: boolean;
}

export interface SellerListingCounts {
  active: number;
  paused: number;
  soldOut: number;
  activeThisWeek: number;
}

export interface SellerListingsPage {
  items: SellerListingSummary[];
  meta: PaginationMeta & { counts: SellerListingCounts };
}

export interface ListingEligibility {
  canCreate: boolean;
  stripeAccountReady: boolean;
  hasPrimaryAddress: boolean;
}

export interface SellerListing extends Omit<CreatedListing, 'price'> {
  price: string;
  platformFee: string;
  netAmount: string;
}

export interface SellerAccounts {
  isReady(sellerId: string): Promise<boolean>;
}

export interface SellerAddresses {
  hasPrimaryAddress(userId: string): Promise<boolean>;
}

export interface SellerListingsDependencies {
  repository: SellerListingsRepository;
  sellerAccounts: SellerAccounts;
  sellerAddresses: SellerAddresses;
  isOwnListingPhoto: (url: string, sellerId: string) => boolean;
  runInTransaction: TransactionRunner;
  now?: () => Date;
}

function toSellerListingSummary({ price, ...listing }: SellerListingRecord): SellerListingSummary {
  return { ...listing, price: price.toFixed(2), soldOut: isSoldOut(listing) };
}

function assertCanCreate({ stripeAccountReady, hasPrimaryAddress }: ListingEligibility): void {
  if (!stripeAccountReady) throw new StripeAccountNotReadyError();
  if (!hasPrimaryAddress) throw new PrimaryAddressRequiredError();
}

function toSellerListing({ price, ...listing }: CreatedListing): SellerListing {
  const formattedPrice = price.toFixed(2);
  return { ...listing, price: formattedPrice, ...calculatePlatformFee(formattedPrice) };
}

export class SellerListingsService {
  constructor(private readonly deps: SellerListingsDependencies) {}

  async getEligibility(sellerId: string): Promise<ListingEligibility> {
    const [stripeAccountReady, hasPrimaryAddress] = await Promise.all([
      this.deps.sellerAccounts.isReady(sellerId),
      this.deps.sellerAddresses.hasPrimaryAddress(sellerId),
    ]);
    return {
      canCreate: stripeAccountReady && hasPrimaryAddress,
      stripeAccountReady,
      hasPrimaryAddress,
    };
  }

  async create(sellerId: string, input: CreateListingInput): Promise<SellerListing> {
    assertCanCreate(await this.getEligibility(sellerId));
    this.assertOwnPhotos(sellerId, input.photoUrls);
    const listing = await this.deps.runInTransaction(async (tx) => {
      await this.assertActiveReferences(input, tx);
      return this.deps.repository.create({ ...input, sellerId }, tx);
    });
    return toSellerListing(listing);
  }

  async list(sellerId: string, query: ListSellerListingsQuery): Promise<SellerListingsPage> {
    const [page, counts] = await Promise.all([
      this.deps.repository.findPageBySeller(sellerId, filterForTab(query.status), query),
      this.countListings(sellerId),
    ]);
    return {
      items: page.items.map(toSellerListingSummary),
      meta: { ...buildPaginationMeta(query, page.total), counts },
    };
  }

  private async countListings(sellerId: string): Promise<SellerListingCounts> {
    const { repository } = this.deps;
    const activeSince = { ...filterForTab('ACTIVE'), createdSince: this.recentListingsStart() };
    const [active, paused, soldOut, activeThisWeek] = await Promise.all([
      repository.countBySeller(sellerId, filterForTab('ACTIVE')),
      repository.countBySeller(sellerId, filterForTab('PAUSED')),
      repository.countBySeller(sellerId, filterForTab('SOLD_OUT')),
      repository.countBySeller(sellerId, activeSince),
    ]);
    return { active, paused, soldOut, activeThisWeek };
  }

  private recentListingsStart(): Date {
    const now = this.deps.now?.() ?? new Date();
    return new Date(now.getTime() - RECENT_LISTINGS_DAYS * DAY_IN_MS);
  }

  private assertOwnPhotos(sellerId: string, photoUrls: string[]): void {
    if (!photoUrls.every((url) => this.deps.isOwnListingPhoto(url, sellerId))) {
      throw new ForeignListingPhotoError();
    }
  }

  private async assertActiveReferences(
    { cardId, conditionId }: CreateListingInput,
    tx: Transaction,
  ) {
    const { repository } = this.deps;
    if (!(await repository.lockActiveCard(cardId, tx))) throw new ListingCardNotFoundError();
    if (!(await repository.lockActiveCondition(conditionId, tx))) {
      throw new CardConditionNotFoundError();
    }
  }
}
