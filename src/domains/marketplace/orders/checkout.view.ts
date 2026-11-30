import type { PurchaseListing } from '@/domains/marketplace/listings/listing-purchase.service';
import type { Address } from '@/domains/users/addresses/addresses.service';

import type { ShippingQuote } from './shipping-quoter';

export interface CheckoutListing {
  id: string;
  price: string;
  card: {
    id: string;
    name: string;
    number: string | null;
    frontImageUrl: string | null;
    albumTitle: string | null;
  };
  condition: { name: string } | null;
  seller: { id: string; username: string | null; location: { city: string; state: string } | null };
}

export interface Checkout {
  listing: CheckoutListing;
  addresses: Address[];
  defaultAddressId: string | null;
  cpfRequired: boolean;
}

export interface ShippingOptionView {
  serviceId: string;
  carrier: string;
  service: string;
  price: string;
  deliveryDays: number;
}

function sellerOf({
  id,
  username,
  addresses,
}: PurchaseListing['seller']): CheckoutListing['seller'] {
  const origin = addresses[0];
  return { id, username, location: origin ? { city: origin.city, state: origin.state } : null };
}

export function toCheckoutListing({
  id,
  price,
  card,
  condition,
  seller,
}: PurchaseListing): CheckoutListing {
  const { album, ...identity } = card;
  return {
    id,
    price: price.toFixed(2),
    card: { ...identity, albumTitle: album?.title ?? null },
    condition,
    seller: sellerOf(seller),
  };
}

export function toShippingOption({ price, ...option }: ShippingQuote): ShippingOptionView {
  return { ...option, price: price.toFixed(2) };
}
