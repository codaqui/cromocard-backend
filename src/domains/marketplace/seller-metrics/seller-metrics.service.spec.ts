import { describe, expect, it, vi } from 'vitest';

import type {
  CardConditionSales,
  RankedCard,
  SellerMetricsRepository,
} from './seller-metrics.repository';
import { SellerMetricsService } from './seller-metrics.service';
import { topCardsQuerySchema } from './seller-metrics.validator';

const SELLER = 'seller-1';
const NOW = new Date('2026-11-30T15:00:00.000Z');
const MINT = { id: 'mint', name: 'Mint', sortOrder: 1 };
const NEAR_MINT = { id: 'near-mint', name: 'Near Mint', sortOrder: 2 };

const card = (id: string, name: string): RankedCard => ({
  id,
  name,
  number: null,
  frontImageUrl: null,
  album: null,
});

const CARDS = [
  card('charizard', 'Charizard'),
  card('messi', 'Messi'),
  card('suicune', 'Suicune'),
  card('pikachu', 'Pikachu'),
  card('mewtwo', 'Mewtwo'),
  card('blastoise', 'Blastoise'),
  card('mox', 'Mox Diamond'),
];

const sale = (cardId: string, units: number, revenue: number): CardConditionSales => ({
  cardId,
  conditionId: 'mint',
  units,
  revenueCents: revenue * 100,
});

const saleIn = (conditionId: string | null, sold: CardConditionSales) => ({ ...sold, conditionId });

const CA1_SALES = [sale('charizard', 8, 6400), sale('messi', 6, 4200), sale('suicune', 15, 3600)];

function setup(sales: CardConditionSales[], hasSales = sales.length > 0) {
  const salesByCardAndCondition = vi.fn(() => Promise.resolve(sales));
  const repository: SellerMetricsRepository = {
    salesByCardAndCondition,
    findCards: (ids) => Promise.resolve(CARDS.filter(({ id }) => ids.includes(id))),
    findConditions: (ids) =>
      Promise.resolve([MINT, NEAR_MINT].filter(({ id }) => ids.includes(id))),
    hasSales: () => Promise.resolve(hasSales),
  };
  const service = new SellerMetricsService({ repository, now: () => NOW });
  return { service, salesByCardAndCondition };
}

const topCards = (service: SellerMetricsService, query: object = {}) =>
  service.getTopCards(SELLER, topCardsQuerySchema.parse(query));

const names = (page: Awaited<ReturnType<typeof topCards>>) =>
  page.items.map(({ card: { name } }) => name);

describe('SellerMetricsService.getTopCards', () => {
  it('CA1: ordena pelo faturamento, com posição, unidades, preço médio e faturamento', async () => {
    const { service } = setup(CA1_SALES);

    const page = await topCards(service);

    expect(names(page)).toEqual(['Charizard', 'Messi', 'Suicune']);
    expect(page.items[0]).toMatchObject({
      position: 1,
      unitsSold: 8,
      averagePrice: '800.00',
      revenue: '6400.00',
      condition: { name: 'Mint' },
    });
    expect(page.meta).toEqual({ limit: 5, sort: 'revenue', hasSalesEver: true });
  });

  it('CA9: "Unidades vendidas" ordena pelas unidades', async () => {
    const { service } = setup(CA1_SALES);

    const page = await topCards(service, { sort: 'units' });

    expect(names(page)).toEqual(['Suicune', 'Charizard', 'Messi']);
    expect(page.meta.sort).toBe('units');
  });

  it('CA10: mostra só as 5 primeiras', async () => {
    const sales = CARDS.map(({ id }, index) => sale(id, 1, 100 * (index + 1)));
    const { service } = setup(sales);

    const page = await topCards(service);

    expect(page.items).toHaveLength(5);
    expect(page.items.map(({ position }) => position)).toEqual([1, 2, 3, 4, 5]);
    expect(names(page)[0]).toBe('Mox Diamond');
  });

  it('CA10: soma as condições da mesma carta e mostra a de mais unidades no selo', async () => {
    const { service } = setup([
      sale('charizard', 3, 2400),
      saleIn('near-mint', sale('charizard', 1, 700)),
    ]);

    const [charizard] = (await topCards(service)).items;

    expect(charizard).toMatchObject({
      unitsSold: 4,
      revenue: '3100.00',
      averagePrice: '775.00',
      condition: { name: 'Mint' },
    });
  });

  it('no empate de unidades, o selo fica com a condição de maior ordem', async () => {
    const { service } = setup([
      sale('charizard', 1, 800),
      saleIn('near-mint', sale('charizard', 1, 700)),
    ]);

    const [charizard] = (await topCards(service)).items;

    expect(charizard?.condition).toEqual({ name: 'Near Mint' });
  });

  it('venda sem condição não ganha selo', async () => {
    const { service } = setup([saleIn(null, sale('charizard', 2, 1000))]);

    const [charizard] = (await topCards(service)).items;

    expect(charizard?.condition).toBeNull();
  });

  it('no empate do valor, ordena pelo nome da carta', async () => {
    const { service } = setup([sale('suicune', 1, 500), sale('messi', 1, 500)]);

    expect(names(await topCards(service))).toEqual(['Messi', 'Suicune']);
  });

  it('carta que não existe mais no catálogo fica fora', async () => {
    const { service } = setup([sale('sumida', 9, 9000), sale('messi', 1, 100)]);

    expect(names(await topCards(service))).toEqual(['Messi']);
  });

  it('CA4: sem vendas no período, devolve a lista vazia e diz se o vendedor já vendeu', async () => {
    const neverSold = await topCards(setup([], false).service);
    const soldBefore = await topCards(setup([], true).service);

    expect(neverSold).toMatchObject({ items: [], meta: { hasSalesEver: false } });
    expect(soldBefore).toMatchObject({ items: [], meta: { hasSalesEver: true } });
  });

  it('CA3: busca as vendas do mês atual quando não recebe o período', async () => {
    const { service, salesByCardAndCondition } = setup([]);

    await topCards(service);

    expect(salesByCardAndCondition).toHaveBeenCalledWith(SELLER, {
      from: new Date('2026-11-01T03:00:00.000Z'),
      to: NOW,
    });
  });
});
