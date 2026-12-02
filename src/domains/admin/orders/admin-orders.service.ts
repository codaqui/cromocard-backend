import { OrderNotFoundError } from '@/domains/marketplace/orders/orders.errors';
import { fromCents } from '@/domains/marketplace/shared/platform-fee';
import { buildPaginationMeta, type PaginationMeta, toSkipTake } from '@/shared/utils/pagination';
import {
  BRASILIA_TIME_ZONE,
  DAY_IN_MS,
  daysBefore,
  startOfMonthIn,
} from '@/shared/utils/time-zone';

import {
  type AdminOrderDetail,
  type AdminOrderListItem,
  type TabCounts,
  tabCountsOf,
  toAdminOrderDetail,
  toAdminOrderListItem,
} from './admin-order.view';
import type {
  AdminOrdersFilter,
  AdminOrdersReader,
  OrderTotalsCents,
  SummaryWindow,
} from './admin-orders.repository';
import { orderSearchOf } from './admin-orders.search';
import type { StatusContext } from './admin-orders.status-detail';
import type { AdminOrderPeriod, ListAdminOrdersQuery } from './admin-orders.validator';

export const RELEASE_WINDOW_DAYS = 7;

export interface AdminOrdersDeps {
  repository: AdminOrdersReader;
  releaseDays: number;
  now: () => Date;
}

export interface AmountTotals {
  amount: string;
  orders: number;
}

export interface AdminOrdersSummary {
  custody: AmountTotals;
  toReleaseIn7Days: AmountTotals;
  releasedThisMonth: AmountTotals;
  pendingTransfers: { orders: number };
}

export interface AdminOrdersList {
  items: AdminOrderListItem[];
  meta: PaginationMeta & { counts: TabCounts };
}

const amountOf = ({ cents, orders }: OrderTotalsCents): AmountTotals => ({
  amount: fromCents(BigInt(cents)),
  orders,
});

const sinceOf = (period: AdminOrderPeriod, now: Date) =>
  period === 'all' ? undefined : daysBefore(now, Number(period));

export class AdminOrdersService {
  constructor(private readonly deps: AdminOrdersDeps) {}

  async summary(): Promise<AdminOrdersSummary> {
    const totals = await this.deps.repository.summary(this.summaryWindow());
    return {
      custody: amountOf(totals.custody),
      toReleaseIn7Days: amountOf(totals.toReleaseIn7Days),
      releasedThisMonth: amountOf(totals.releasedThisMonth),
      pendingTransfers: { orders: totals.pendingTransfers },
    };
  }

  async list(query: ListAdminOrdersQuery): Promise<AdminOrdersList> {
    const context = this.context();
    const filter: AdminOrdersFilter = {
      since: sinceOf(query.period, context.now),
      search: query.q === undefined ? undefined : orderSearchOf(query.q),
    };
    const [records, rows] = await Promise.all([
      this.deps.repository.list({ ...filter, tab: query.tab, ...toSkipTake(query) }),
      this.deps.repository.countByTab(filter),
    ]);
    const counts = tabCountsOf(rows);
    const items = records.map((record) => toAdminOrderListItem(record, context));
    return { items, meta: { ...buildPaginationMeta(query, counts[query.tab]), counts } };
  }

  async findDetail(id: string): Promise<AdminOrderDetail> {
    const order = await this.deps.repository.findDetail(id);
    if (!order) throw new OrderNotFoundError();
    return toAdminOrderDetail(order, this.context());
  }

  private context(): StatusContext {
    return { now: this.deps.now(), releaseDays: this.deps.releaseDays };
  }

  private summaryWindow(): SummaryWindow {
    const now = this.deps.now();
    const windowDays = RELEASE_WINDOW_DAYS - this.deps.releaseDays;
    return {
      deliveredBy: new Date(now.getTime() + windowDays * DAY_IN_MS),
      monthStart: startOfMonthIn(now, BRASILIA_TIME_ZONE),
    };
  }
}
