export const BRASILIA_TIME_ZONE = 'America/Sao_Paulo';

export interface DateRange {
  from: Date;
  to: Date;
}

export const DAY_IN_MS = 24 * 60 * 60 * 1000;
const MAX_MONTHS = 120;

type ZonedParts = Record<'year' | 'month' | 'day' | 'hour' | 'minute' | 'second', number>;

function zonedParts(instant: Date, timeZone: string): ZonedParts {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant);
  return Object.fromEntries(parts.map(({ type, value }) => [type, Number(value)])) as ZonedParts;
}

function offsetInMs(instant: Date, timeZone: string): number {
  const { year, month, day, hour, minute, second } = zonedParts(instant, timeZone);
  const zonedAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  return zonedAsUtc - (instant.getTime() - instant.getMilliseconds());
}

export function startOfDayIn(instant: Date, timeZone: string): Date {
  const { year, month, day } = zonedParts(instant, timeZone);
  const midnightAsUtc = Date.UTC(year, month - 1, day);
  return new Date(midnightAsUtc - offsetInMs(new Date(midnightAsUtc), timeZone));
}

const LOCAL_DATE_TIME = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::(\d{2}))?$/;

/** Lê `AAAA-MM-DD HH:MM[:SS]`, sem fuso, como a hora daquele fuso; `null` fora do formato. */
export function localDateTimeIn(value: string, timeZone: string): Date | null {
  const match = LOCAL_DATE_TIME.exec(value.trim());
  if (!match) return null;
  const [, date, time, seconds = '00'] = match;
  const asUtc = Date.parse(`${date}T${time}:${seconds}Z`);
  if (Number.isNaN(asUtc)) return null;
  return new Date(asUtc - offsetInMs(new Date(asUtc), timeZone));
}

export function startOfMonthIn(instant: Date, timeZone: string): Date {
  const { year, month } = zonedParts(instant, timeZone);
  return startOfDayIn(new Date(Date.UTC(year, month - 1, 1, 12)), timeZone);
}

export function daysBefore(instant: Date, days: number): Date {
  return new Date(instant.getTime() - days * DAY_IN_MS);
}

export function monthIn(instant: Date, timeZone: string): string {
  const { year, month } = zonedParts(instant, timeZone);
  return `${year}-${String(month).padStart(2, '0')}`;
}

function nextMonth(month: string): string {
  const next = new Date(`${month}-01T00:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return next.toISOString().slice(0, 7);
}

export function monthsWithin({ from, to }: DateRange, timeZone: string): string[] {
  const last = monthIn(to, timeZone);
  let current = monthIn(from, timeZone);
  const months = [current];
  while (current !== last && months.length < MAX_MONTHS) {
    current = nextMonth(current);
    months.push(current);
  }
  return months;
}
