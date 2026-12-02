import { type DateRange, daysBefore } from '@/shared/utils/time-zone';

export const PRICE_WINDOW_DAYS = 30;

export type CardPricesInCents = Map<string, number>;
export type AlbumValuesInCents = Map<string, number>;

export function recentPriceWindow(now: Date): DateRange {
  return { from: daysBefore(now, PRICE_WINDOW_DAYS), to: now };
}

export interface CollectionPrices {
  averagePrices(cardIds: string[], range: DateRange): Promise<CardPricesInCents>;
  averagePricesByAlbum(collectionId: string, range: DateRange): Promise<AlbumValuesInCents>;
}
