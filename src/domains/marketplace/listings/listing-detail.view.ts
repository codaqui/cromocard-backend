import { availabilityOf, type ListingAvailability } from './listing-availability';
import type { ListingDetailRecord } from './listing-detail.repository';
import { locationOf, type SellerLocation } from './seller-location';

type Named = { name: string } | null;

export interface ListingDetail {
  id: string;
  price: string;
  availableQuantity: number;
  availability: ListingAvailability;
  card: {
    id: string;
    name: string;
    number: string | null;
    frontImageUrl: string | null;
    album: { title: string } | null;
    category: Named;
    rarity: Named;
    language: Named;
  };
  condition: Named;
  seller: { id: string; username: string | null; location: SellerLocation | null };
}

export function toListingDetail(record: ListingDetailRecord): ListingDetail {
  const { seller, price, status, ...listing } = record;
  return {
    ...listing,
    price: price.toFixed(2),
    availability: availabilityOf({
      status,
      availableQuantity: listing.availableQuantity,
      sellerId: seller.id,
    }),
    seller: { id: seller.id, username: seller.username, location: locationOf(seller.addresses) },
  };
}
