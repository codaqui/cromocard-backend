import { type DateRange, daysBefore } from '@/shared/utils/time-zone';

import type {
  AlbumScope,
  CollectionAlbumDetailRepository,
} from './collection-album-detail.repository';
import type { CardPricesInCents, CollectionPrices } from './collection-prices';

export const AVERAGE_PRICE_DAYS = 30;
export const HIGHLIGHTS_LIMIT = 3;
const CENTS_PER_REAL = 100;

export interface AlbumPricesDeps {
  albums: Pick<CollectionAlbumDetailRepository, 'findOwnedCardIds'>;
  prices: Pick<CollectionPrices, 'averagePrices'>;
}

export interface HighlightCandidate {
  cardId: string;
  name: string;
  number: string | null;
  frontImageUrl: string | null;
}

export interface AlbumHighlight extends HighlightCandidate {
  averagePrice: string;
}

export const formatCents = (cents: number) => (cents / CENTS_PER_REAL).toFixed(2);

/** A janela da média de venda da CCD007: os últimos 30 dias até agora. */
export function averagePriceWindow(now: Date): DateRange {
  return { from: daysBefore(now, AVERAGE_PRICE_DAYS), to: now };
}

/** A média de venda de cada carta possuída do álbum na janela; carta sem venda fica fora (CCD019 L10). */
export async function ownedCardPrices(
  deps: AlbumPricesDeps,
  scope: AlbumScope,
  window: DateRange,
): Promise<CardPricesInCents> {
  const cardIds = await deps.albums.findOwnedCardIds(scope);
  if (cardIds.length === 0) return new Map();
  return deps.prices.averagePrices(cardIds, window);
}

/** O valor estimado do álbum: a soma das médias das cartas possuídas, cada uma uma vez (R14, CCD007). */
export function estimatedValueOf(prices: CardPricesInCents): string {
  const cents = [...prices.values()].reduce((total, price) => total + price, 0);
  return formatCents(cents);
}

const naturalOrder = new Intl.Collator('pt-BR', { numeric: true });

/** O número em ordem natural ("#2" antes de "#10"), com a carta sem número no fim, como na grade do álbum. */
function compareNumbers(first: string | null, second: string | null): number {
  if (first === second) return 0;
  if (first === null) return 1;
  if (second === null) return -1;
  return naturalOrder.compare(first, second);
}

interface PricedCandidate {
  card: HighlightCandidate;
  cents: number;
}

function pricedCandidates(
  candidates: HighlightCandidate[],
  prices: CardPricesInCents,
): PricedCandidate[] {
  return candidates.flatMap((card) => {
    const cents = prices.get(card.cardId);
    return cents === undefined ? [] : [{ card, cents }];
  });
}

const byHighestPrice = (first: PricedCandidate, second: PricedCandidate) =>
  second.cents - first.cents ||
  compareNumbers(first.card.number, second.card.number) ||
  first.card.cardId.localeCompare(second.card.cardId);

/** As três cartas possuídas de maior média de venda; o empate vai pelo número da carta (R14, L4). */
export function topHighlights(
  candidates: HighlightCandidate[],
  prices: CardPricesInCents,
): AlbumHighlight[] {
  return pricedCandidates(candidates, prices)
    .sort(byHighestPrice)
    .slice(0, HIGHLIGHTS_LIMIT)
    .map(({ card, cents }) => ({ ...card, averagePrice: formatCents(cents) }));
}
