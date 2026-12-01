import { describe, expect, it, vi } from 'vitest';

import type { DailySales, Payouts, SellerSalesRepository } from './seller-metrics.repository';
import { previousRangeOf, SellerSalesService } from './seller-sales.service';
import { salesSummaryQuerySchema } from './seller-metrics.validator';

const SELLER = 'seller-1';
const NOW = new Date('2026-11-30T15:00:00.000Z');

const day = (date: string, revenue: number, units = 1): DailySales => ({
  day: date,
  revenueCents: revenue * 100,
  units,
  count: 1,
});

interface Setup {
  current?: DailySales[];
  previous?: DailySales[];
  payouts?: Payouts;
  hasSales?: boolean;
}

function setup({ current = [], previous = [], payouts, hasSales = true }: Setup = {}) {
  const dailySales = vi
    .fn<SellerSalesRepository['dailySales']>()
    .mockResolvedValueOnce(current)
    .mockResolvedValueOnce(previous);
  const repository: SellerSalesRepository = {
    dailySales,
    payouts: () => Promise.resolve(payouts ?? { releasedCents: 0n, pendingCents: 0n }),
    hasSales: () => Promise.resolve(hasSales),
  };
  return { service: new SellerSalesService({ repository, now: () => NOW }), dailySales };
}

const summaryOf = (service: SellerSalesService, query: object = {}) =>
  service.getSummary(SELLER, salesSummaryQuerySchema.parse(query));

describe('SellerSalesService.getSummary', () => {
  it('CA1: soma o total, as vendas concluídas e as unidades do período', async () => {
    const { service } = setup({
      current: [day('2026-11-02', 100), day('2026-11-10', 200, 2), day('2026-11-28', 300)],
    });

    const { sales } = await summaryOf(service);

    expect(sales).toMatchObject({ revenue: '600.00', count: 3, units: 4 });
  });

  it('CA13: compara o total com o período anterior', async () => {
    const { service } = setup({
      current: [day('2026-11-02', 600)],
      previous: [day('2026-10-02', 500)],
    });

    expect((await summaryOf(service)).sales.variationPercent).toBe(20);
  });

  it('sem venda no período anterior, a variação fica nula', async () => {
    const { service } = setup({ current: [day('2026-11-02', 600)] });

    expect((await summaryOf(service)).sales.variationPercent).toBeNull();
  });

  it('CA12: devolve o liberado no período e o valor a liberar', async () => {
    const { service } = setup({ payouts: { releasedCents: 30_000n, pendingCents: 20_000n } });

    expect((await summaryOf(service)).payouts).toEqual({ released: '300.00', pending: '200.00' });
  });

  it('R5: a série tem um ponto por dia do mês, com zero nos dias sem venda', async () => {
    const { service } = setup({ current: [day('2026-11-10', 200, 2)] });

    const { daily } = await summaryOf(service);

    expect(daily).toHaveLength(30);
    expect(daily[0]).toEqual({ date: '2026-11-01', revenue: '0.00', units: 0 });
    expect(daily[9]).toEqual({ date: '2026-11-10', revenue: '200.00', units: 2 });
    expect(daily.at(-1)?.date).toBe('2026-11-30');
  });

  it('R5: a série não pula nem repete dia na troca do horário de verão', async () => {
    const { service } = setup();

    const { daily } = await summaryOf(service, {
      from: '2018-11-03T23:30:00-03:00',
      to: '2018-11-04T12:00:00-03:00',
    });

    expect(daily.map(({ date }) => date)).toEqual(['2018-11-03', '2018-11-04']);
  });

  it('R5: um intervalo invertido não prende a série num laço sem fim', async () => {
    const { service } = setup();

    const { daily } = await service.getSummary(SELLER, {
      from: '2026-11-30T00:00:00-03:00',
      to: '2026-11-01T00:00:00-03:00',
    });

    expect(daily).toHaveLength(5 * 366 + 1);
  });

  it('CA13: o melhor dia é o de maior faturamento, e hoje traz as vendas do dia', async () => {
    const { service } = setup({
      current: [day('2026-11-10', 200, 2), day('2026-11-28', 300, 1), day('2026-11-30', 100, 3)],
    });

    const { highlights } = await summaryOf(service);

    expect(highlights).toEqual({
      bestDay: { date: '2026-11-28', revenue: '300.00', units: 1 },
      today: { revenue: '100.00', units: 3 },
    });
  });

  it('CA3, CA14: sem venda, tudo zerado, sem melhor dia, e diz se o vendedor já vendeu', async () => {
    const { service } = setup({ hasSales: false });

    const summary = await summaryOf(service);

    expect(summary.sales).toEqual({ revenue: '0.00', count: 0, units: 0, variationPercent: null });
    expect(summary.highlights).toEqual({ bestDay: null, today: { revenue: '0.00', units: 0 } });
    expect(summary.hasSalesEver).toBe(false);
  });

  it('CA11: o período escolhido define o intervalo, e o anterior tem a mesma duração', async () => {
    const { service, dailySales } = setup();

    const { range } = await summaryOf(service, { period: 'today' });

    expect(range).toEqual({ from: new Date('2026-11-30T03:00:00.000Z'), to: NOW });
    expect(dailySales).toHaveBeenNthCalledWith(2, SELLER, previousRangeOf(range));
    expect(previousRangeOf(range)).toEqual({
      from: new Date('2026-11-29T15:00:00.000Z'),
      to: new Date('2026-11-30T03:00:00.000Z'),
    });
  });
});
