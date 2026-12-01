import { describe, expect, it } from 'vitest';

import { resolveSellerPeriod } from './seller-metrics.period';
import { topCardsQuerySchema } from './seller-metrics.validator';

const NOW = new Date('2026-11-30T15:00:00.000Z');

describe('resolveSellerPeriod', () => {
  it('R5: sem período, começa no dia 1 do mês, à meia-noite de Brasília', () => {
    expect(resolveSellerPeriod({}, NOW)).toEqual({
      from: new Date('2026-11-01T03:00:00.000Z'),
      to: NOW,
    });
  });

  it.each([
    ['today', '2026-11-30T03:00:00.000Z'],
    ['7d', '2026-11-24T03:00:00.000Z'],
    ['1y', '2025-12-01T03:00:00.000Z'],
  ] as const)('R5: %s começa em %s', (period, from) => {
    expect(resolveSellerPeriod({ period }, NOW).from).toEqual(new Date(from));
  });

  it('CA3: o mês respeita o fuso de Brasília na virada do dia', () => {
    const lateOnFirstDayInUtc = new Date('2026-12-01T02:00:00.000Z');

    expect(resolveSellerPeriod({ period: 'month' }, lateOnFirstDayInUtc).from).toEqual(
      new Date('2026-11-01T03:00:00.000Z'),
    );
  });

  it('R5: o intervalo personalizado usa as datas recebidas', () => {
    const range = { from: '2026-10-01T00:00:00.000Z', to: '2026-10-31T00:00:00.000Z' };

    expect(resolveSellerPeriod(range, NOW)).toEqual({
      from: new Date(range.from),
      to: new Date(range.to),
    });
  });
});

describe('topCardsQuerySchema', () => {
  const messageOf = (query: object) =>
    topCardsQuerySchema.safeParse(query).error?.issues[0]?.message;

  it('R8: ordena pelo faturamento quando não recebe a ordenação', () => {
    expect(topCardsQuerySchema.parse({})).toEqual({ sort: 'revenue' });
  });

  it('recusa o intervalo pela metade, invertido, longo demais ou junto com o período', () => {
    expect(messageOf({ from: '2026-11-01T00:00:00Z' })).toBe('Informe as duas datas do intervalo');
    expect(messageOf({ from: '2026-11-10T00:00:00Z', to: '2026-11-01T00:00:00Z' })).toBe(
      'A data final precisa ser depois da inicial',
    );
    expect(messageOf({ from: '2020-01-01T00:00:00Z', to: '2026-01-01T00:00:00Z' })).toBe(
      'O intervalo pode ter no máximo 5 anos',
    );
    expect(
      messageOf({ period: 'month', from: '2026-11-01T00:00:00Z', to: '2026-11-02T00:00:00Z' }),
    ).toBe('Escolha um período ou um intervalo de datas, não os dois');
  });

  it('recusa período ou ordenação desconhecidos', () => {
    expect(topCardsQuerySchema.safeParse({ period: '30d' }).success).toBe(false);
    expect(topCardsQuerySchema.safeParse({ sort: 'price' }).success).toBe(false);
  });
});
