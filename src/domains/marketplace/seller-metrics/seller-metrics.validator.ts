import { z } from '@/lib/zod';
import { DAY_IN_MS } from '@/shared/utils/time-zone';

export const SELLER_PERIOD_PRESETS = ['today', '7d', 'month', '1y'] as const;
export const TOP_CARDS_SORTS = ['revenue', 'units'] as const;

const MAX_RANGE_IN_DAYS = 5 * 366;

const isoDate = z.iso.datetime({ offset: true, error: 'Informe a data no formato ISO 8601' });

interface PeriodFields {
  period?: string;
  from?: string;
  to?: string;
}

const hasBothOrNeither = ({ from, to }: PeriodFields) => Boolean(from) === Boolean(to);

const rangeInDays = ({ from, to }: PeriodFields) =>
  from && to ? (new Date(to).getTime() - new Date(from).getTime()) / DAY_IN_MS : 0;

export const topCardsQuerySchema = z
  .object({
    period: z.enum(SELLER_PERIOD_PRESETS).optional(),
    from: isoDate.optional(),
    to: isoDate.optional(),
    sort: z.enum(TOP_CARDS_SORTS).default('revenue'),
  })
  .refine(hasBothOrNeither, { path: ['to'], error: 'Informe as duas datas do intervalo' })
  .refine((fields) => rangeInDays(fields) >= 0, {
    path: ['to'],
    error: 'A data final precisa ser depois da inicial',
  })
  .refine((fields) => rangeInDays(fields) <= MAX_RANGE_IN_DAYS, {
    path: ['to'],
    error: 'O intervalo pode ter no máximo 5 anos',
  })
  .refine(({ period, from }) => !(period && from), {
    path: ['period'],
    error: 'Escolha um período ou um intervalo de datas, não os dois',
  });

export type SellerPeriodPreset = (typeof SELLER_PERIOD_PRESETS)[number];
export type TopCardsSort = (typeof TOP_CARDS_SORTS)[number];
export type TopCardsQuery = z.infer<typeof topCardsQuerySchema>;
export type SellerPeriodQuery = Pick<TopCardsQuery, 'period' | 'from' | 'to'>;
