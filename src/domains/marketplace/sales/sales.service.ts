import { OrderNotFoundError } from '@/domains/marketplace/orders/orders.errors';
import { buildPaginationMeta, type PaginationMeta, toSkipTake } from '@/shared/utils/pagination';
import { BRASILIA_TIME_ZONE, daysBefore, startOfMonthIn } from '@/shared/utils/time-zone';

import {
  carriersOf,
  retainedAmountOf,
  type SaleDetail,
  type SaleListItem,
  TAB_STATUSES,
  type TabCounts,
  toSaleDetail,
  toSaleListItem,
  toTabCounts,
} from './sale.view';
import type { SalesRepository } from './sales.repository';
import type { ListSalesQuery } from './sales.validator';

const WEEK_IN_DAYS = 7;

export interface SalesDeps {
  repository: SalesRepository;
  releaseDays: number;
  now: () => Date;
}

export interface SalesSummary {
  awaitingShipment: number;
  inTransit: number;
  inTransitCarriers: string[];
  deliveredThisMonth: number;
  deliveredThisWeek: number;
  retainedAmount: string;
}

export interface SalesList {
  items: SaleListItem[];
  meta: PaginationMeta & { counts: TabCounts; summary: SalesSummary };
}

export class SalesService {
  constructor(private readonly deps: SalesDeps) {}

  async list(sellerId: string, query: ListSalesQuery): Promise<SalesList> {
    const since = daysBefore(this.deps.now(), query.period);
    const { repository } = this.deps;
    const [records, rows, summary] = await Promise.all([
      repository.list({ sellerId, statuses: TAB_STATUSES[query.tab], since, ...toSkipTake(query) }),
      repository.countByStatus(sellerId, since),
      this.summaryOf(sellerId),
    ]);
    const counts = toTabCounts(rows);
    const meta = buildPaginationMeta(query, counts[query.tab]);
    return { items: records.map(toSaleListItem), meta: { ...meta, counts, summary } };
  }

  async findDetail(id: string, sellerId: string): Promise<SaleDetail> {
    const sale = await this.deps.repository.findDetail(id, sellerId);
    if (!sale) throw new OrderNotFoundError();
    return toSaleDetail(sale, this.deps.releaseDays);
  }

  private async summaryOf(sellerId: string): Promise<SalesSummary> {
    const now = this.deps.now();
    const { repository } = this.deps;
    const [rows, methods, deliveredThisMonth, deliveredThisWeek, amounts] = await Promise.all([
      repository.countByStatus(sellerId),
      repository.inTransitMethods(sellerId),
      repository.countDeliveredSince(sellerId, startOfMonthIn(now, BRASILIA_TIME_ZONE)),
      repository.countDeliveredSince(sellerId, daysBefore(now, WEEK_IN_DAYS)),
      repository.retainedItemsAmounts(sellerId),
    ]);
    const counts = toTabCounts(rows);
    return {
      awaitingShipment: counts.PAID,
      inTransit: counts.SHIPPED,
      inTransitCarriers: carriersOf(methods),
      deliveredThisMonth,
      deliveredThisWeek,
      retainedAmount: retainedAmountOf(amounts),
    };
  }
}
