import {
  BRASILIA_TIME_ZONE,
  type DateRange,
  daysBefore,
  startOfDayIn,
} from '@/shared/utils/time-zone';

import type { SellerPeriodPreset, SellerPeriodQuery } from './seller-metrics.validator';

export const DEFAULT_SELLER_PERIOD: SellerPeriodPreset = 'month';

const dayOfMonthFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: BRASILIA_TIME_ZONE,
  day: 'numeric',
});

function dayOfMonth(now: Date): number {
  return Number(dayOfMonthFormat.format(now));
}

const daysBeforeToday: Record<SellerPeriodPreset, (now: Date) => number> = {
  today: () => 0,
  '7d': () => 6,
  month: (now) => dayOfMonth(now) - 1,
  '1y': () => 364,
};

function presetRange(preset: SellerPeriodPreset, now: Date): DateRange {
  const firstDay = daysBefore(now, daysBeforeToday[preset](now));
  return { from: startOfDayIn(firstDay, BRASILIA_TIME_ZONE), to: now };
}

export function resolveSellerPeriod({ period, from, to }: SellerPeriodQuery, now: Date): DateRange {
  if (from && to) return { from: new Date(from), to: new Date(to) };
  return presetRange(period ?? DEFAULT_SELLER_PERIOD, now);
}
