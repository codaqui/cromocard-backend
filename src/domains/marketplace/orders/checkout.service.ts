import type {
  ListingPurchaseService,
  PurchaseListing,
} from '@/domains/marketplace/listings/listing-purchase.service';
import type { AddressesService } from '@/domains/users/addresses/addresses.service';

import type { BuyerGuard } from './buyer-guard';
import {
  type Checkout,
  type ShippingOptionView,
  toCheckoutListing,
  toShippingOption,
} from './checkout.view';
import type { ShippingQuoter } from './shipping-quoter';

export interface CheckoutDeps {
  buyers: BuyerGuard;
  listings: Pick<ListingPurchaseService, 'findPurchasable'>;
  addresses: Pick<AddressesService, 'list' | 'findOwned'>;
  quoter: ShippingQuoter;
}

export interface QuoteRequest {
  listingId: string;
  buyerId: string;
  addressId: string;
}

export class CheckoutService {
  constructor(private readonly deps: CheckoutDeps) {}

  async getCheckout(listingId: string, buyerId: string): Promise<Checkout> {
    const { listing, cpfRequired } = await this.purchase(listingId, buyerId);
    const addresses = await this.deps.addresses.list(buyerId);
    return {
      listing: toCheckoutListing(listing),
      addresses,
      defaultAddressId: addresses[0]?.id ?? null,
      cpfRequired,
    };
  }

  async quote({ listingId, buyerId, addressId }: QuoteRequest): Promise<ShippingOptionView[]> {
    const { listing } = await this.purchase(listingId, buyerId);
    const address = await this.deps.addresses.findOwned(buyerId, addressId);
    const options = await this.deps.quoter.quote(listing, address.zipCode);
    return options.map(toShippingOption);
  }

  private async purchase(
    listingId: string,
    buyerId: string,
  ): Promise<{ listing: PurchaseListing; cpfRequired: boolean }> {
    const buyer = await this.deps.buyers.activeBuyer(buyerId);
    const listing = await this.deps.listings.findPurchasable(listingId, buyerId);
    return { listing, cpfRequired: buyer.cpf === null };
  }
}
