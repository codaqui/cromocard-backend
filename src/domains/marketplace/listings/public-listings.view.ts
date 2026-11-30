import type { PublicListingRecord, RootCategory } from './public-listings.repository';

type Ref = { id: string; name: string };

export interface PublicListing {
  id: string;
  price: string;
  imageUrl: string | null;
  card: { id: string; name: string };
  category: Ref | null;
  album: { id: string; title: string } | null;
  condition: Ref | null;
  seller: { id: string; username: string | null };
}

export interface MostWantedCard {
  card: { id: string; name: string; imageUrl: string | null };
  category: Ref | null;
  salesCount: number;
  fromPrice: string | null;
}

export type RootCategories = Map<string, RootCategory>;

export function categoryIdOf({ card }: PublicListingRecord): string | null {
  return card.categoryId ?? card.album?.categoryId ?? null;
}

export function rootOf(categoryId: string | null, roots: RootCategories): Ref | null {
  return categoryId ? (roots.get(categoryId) ?? null) : null;
}

export function toPublicListing(record: PublicListingRecord, roots: RootCategories): PublicListing {
  const { id, card, photos, price, condition, seller } = record;
  return {
    id,
    price: price.toFixed(2),
    imageUrl: photos[0]?.url ?? card.frontImageUrl,
    card: { id: card.id, name: card.name },
    category: rootOf(categoryIdOf(record), roots),
    album: card.album ? { id: card.album.id, title: card.album.title } : null,
    condition,
    seller,
  };
}
