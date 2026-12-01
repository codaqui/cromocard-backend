import { fromCents } from '@/domains/marketplace/shared/platform-fee';
import { BRASILIA_TIME_ZONE, type DateRange } from '@/shared/utils/time-zone';

import { resolveSellerPeriod } from './seller-metrics.period';
import type { DailySales, SellerSalesRepository } from './seller-metrics.repository';
import type { SalesSummaryQuery } from './seller-metrics.validator';

export interface DayPoint {
  date: string;
  revenue: string;
  units: number;
}

export interface SalesSummary {
  range: DateRange;
  sales: { revenue: string; count: number; units: number; variationPercent: number | null };
  payouts: { released: string; pending: string };
  daily: DayPoint[];
  highlights: { bestDay: DayPoint | null; today: { revenue: string; units: number } };
  hasSalesEver: boolean;
}

export interface SellerSalesDependencies {
  repository: SellerSalesRepository;
  now?: () => Date;
}

const dayFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: BRASILIA_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const dayOf = (instant: Date) => dayFormat.format(instant);

const MAX_DAYS = 5 * 366 + 1;

function nextDay(day: string): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function daysWithin({ from, to }: DateRange): string[] {
  const last = dayOf(to);
  const days = [dayOf(from)];
  while (days.at(-1) !== last && days.length < MAX_DAYS) {
    days.push(nextDay(days.at(-1) ?? last));
  }
  return days;
}

const sum = (rows: DailySales[], key: 'revenueCents' | 'units' | 'count') =>
  rows.reduce((total, row) => total + row[key], 0);

function variationOf(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

const toPoint = (date: string, row?: DailySales): DayPoint => ({
  date,
  revenue: fromCents(BigInt(row?.revenueCents ?? 0)),
  units: row?.units ?? 0,
});

function bestDayOf(rows: DailySales[]): DayPoint | null {
  const best = rows.reduce<DailySales | undefined>(
    (top, row) => (!top || row.revenueCents > top.revenueCents ? row : top),
    undefined,
  );
  return best ? toPoint(best.day, best) : null;
}

export function previousRangeOf({ from, to }: DateRange): DateRange {
  const length = to.getTime() - from.getTime();
  return { from: new Date(from.getTime() - length), to: from };
}

export class SellerSalesService {
  constructor(private readonly deps: SellerSalesDependencies) {}

  async getSummary(sellerId: string, query: SalesSummaryQuery): Promise<SalesSummary> {
    const now = this.deps.now?.() ?? new Date();
    const range = resolveSellerPeriod(query, now);
    const { repository } = this.deps;
    const [rows, previous, payouts, hasSalesEver] = await Promise.all([
      repository.dailySales(sellerId, range),
      repository.dailySales(sellerId, previousRangeOf(range)),
      repository.payouts(sellerId, range),
      repository.hasSales(sellerId),
    ]);
    return {
      range,
      sales: this.salesOf(rows, previous),
      payouts: {
        released: fromCents(payouts.releasedCents),
        pending: fromCents(payouts.pendingCents),
      },
      daily: this.dailyOf(range, rows),
      highlights: { bestDay: bestDayOf(rows), today: this.todayOf(rows, now) },
      hasSalesEver,
    };
  }

  private salesOf(rows: DailySales[], previous: DailySales[]): SalesSummary['sales'] {
    const revenueCents = sum(rows, 'revenueCents');
    return {
      revenue: fromCents(BigInt(revenueCents)),
      count: sum(rows, 'count'),
      units: sum(rows, 'units'),
      variationPercent: variationOf(revenueCents, sum(previous, 'revenueCents')),
    };
  }

  private dailyOf(range: DateRange, rows: DailySales[]): DayPoint[] {
    const byDay = new Map(rows.map((row) => [row.day, row]));
    return daysWithin(range).map((day) => toPoint(day, byDay.get(day)));
  }

  private todayOf(rows: DailySales[], now: Date): { revenue: string; units: number } {
    const { revenue, units } = toPoint(
      dayOf(now),
      rows.find(({ day }) => day === dayOf(now)),
    );
    return { revenue, units };
  }
}
