import { fromCents } from '@/domains/marketplace/shared/platform-fee';

import { resolveSellerPeriod } from './seller-metrics.period';
import type {
  CardConditionSales,
  RankedCard,
  RankedCondition,
  SellerMetricsRepository,
} from './seller-metrics.repository';
import type { TopCardsQuery, TopCardsSort } from './seller-metrics.validator';

export const TOP_CARDS_LIMIT = 5;

export interface TopCard {
  position: number;
  unitsSold: number;
  averagePrice: string;
  revenue: string;
  card: RankedCard;
  condition: { name: string } | null;
}

export interface TopCardsPage {
  items: TopCard[];
  meta: { limit: number; sort: TopCardsSort; hasSalesEver: boolean };
}

interface CardTotals {
  cardId: string;
  units: number;
  revenueCents: number;
  conditions: Map<string, number>;
}

export interface SellerMetricsDependencies {
  repository: SellerMetricsRepository;
  now?: () => Date;
}

function addSale(totals: Map<string, CardTotals>, sale: CardConditionSales): void {
  const card = totals.get(sale.cardId) ?? {
    cardId: sale.cardId,
    units: 0,
    revenueCents: 0,
    conditions: new Map<string, number>(),
  };
  card.units += sale.units;
  card.revenueCents += sale.revenueCents;
  if (sale.conditionId) {
    card.conditions.set(
      sale.conditionId,
      (card.conditions.get(sale.conditionId) ?? 0) + sale.units,
    );
  }
  totals.set(sale.cardId, card);
}

function totalsByCard(sales: CardConditionSales[]): CardTotals[] {
  const totals = new Map<string, CardTotals>();
  sales.forEach((sale) => addSale(totals, sale));
  return [...totals.values()];
}

const SORT_VALUE: Record<TopCardsSort, (card: CardTotals) => number> = {
  revenue: ({ revenueCents }) => revenueCents,
  units: ({ units }) => units,
};

class ConditionRanking {
  private readonly byId: Map<string, RankedCondition>;

  constructor(conditions: RankedCondition[]) {
    this.byId = new Map(conditions.map((condition) => [condition.id, condition]));
  }

  mostSoldOf({ conditions }: CardTotals): { name: string } | null {
    const ranked = [...conditions.entries()]
      .map(([id, units]) => ({ units, condition: this.byId.get(id) }))
      .filter((entry): entry is { units: number; condition: RankedCondition } =>
        Boolean(entry.condition),
      )
      .sort((a, b) => b.units - a.units || b.condition.sortOrder - a.condition.sortOrder);
    return ranked[0] ? { name: ranked[0].condition.name } : null;
  }
}

function averageOf({ revenueCents, units }: CardTotals): string {
  return fromCents(BigInt(Math.round(revenueCents / units)));
}

export class SellerMetricsService {
  constructor(private readonly deps: SellerMetricsDependencies) {}

  async getTopCards(sellerId: string, query: TopCardsQuery): Promise<TopCardsPage> {
    const { repository } = this.deps;
    const range = resolveSellerPeriod(query, this.deps.now?.() ?? new Date());
    const [sales, hasSalesEver] = await Promise.all([
      repository.salesByCardAndCondition(sellerId, range),
      repository.hasSales(sellerId),
    ]);
    const items = await this.rank(totalsByCard(sales), query.sort);
    return { items, meta: { limit: TOP_CARDS_LIMIT, sort: query.sort, hasSalesEver } };
  }

  private async rank(totals: CardTotals[], sort: TopCardsSort): Promise<TopCard[]> {
    const cards = new Map((await this.findCards(totals)).map((card) => [card.id, card]));
    const conditions = new ConditionRanking(await this.findConditions(totals));
    const byName = (card: CardTotals) => cards.get(card.cardId)?.name ?? '';
    const top = totals
      .filter((card) => cards.has(card.cardId))
      .sort(
        (a, b) => SORT_VALUE[sort](b) - SORT_VALUE[sort](a) || byName(a).localeCompare(byName(b)),
      )
      .slice(0, TOP_CARDS_LIMIT);
    return top.map((card, index) => ({
      position: index + 1,
      unitsSold: card.units,
      averagePrice: averageOf(card),
      revenue: fromCents(BigInt(card.revenueCents)),
      card: cards.get(card.cardId) as RankedCard,
      condition: conditions.mostSoldOf(card),
    }));
  }

  private findCards(totals: CardTotals[]): Promise<RankedCard[]> {
    return this.deps.repository.findCards(totals.map(({ cardId }) => cardId));
  }

  private findConditions(totals: CardTotals[]): Promise<RankedCondition[]> {
    const ids = new Set(totals.flatMap(({ conditions }) => [...conditions.keys()]));
    return this.deps.repository.findConditions([...ids]);
  }
}
