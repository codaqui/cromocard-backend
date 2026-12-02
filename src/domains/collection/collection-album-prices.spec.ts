import { describe, expect, it } from 'vitest';

import type { AlbumScope } from './collection-album-detail.repository';
import {
  averagePriceWindow,
  estimatedValueOf,
  type HighlightCandidate,
  ownedCardPrices,
  topHighlights,
} from './collection-album-prices';
import type { CardPricesInCents } from './collection-prices';

const COPA: AlbumScope = { collectionId: 'colecao-elisa', albumId: 'copa' };
const NOW = new Date('2026-12-01T15:00:00Z');

const candidate = (cardId: string, number: string | null): HighlightCandidate => ({
  cardId,
  name: `Carta ${cardId}`,
  number,
  frontImageUrl: null,
});

const pricesOf = (entries: [string, number][]): CardPricesInCents => new Map(entries);

function pricingWith(owned: string[], prices: CardPricesInCents) {
  const asked: string[][] = [];
  const deps = {
    albums: { findOwnedCardIds: () => Promise.resolve(owned) },
    prices: {
      averagePrices: (cardIds: string[]) => {
        asked.push(cardIds);
        return Promise.resolve(new Map([...prices].filter(([id]) => cardIds.includes(id))));
      },
    },
  };
  return { deps, asked };
}

describe('averagePriceWindow', () => {
  it('R14: a janela da média vai dos últimos 30 dias até agora', () => {
    const { from, to } = averagePriceWindow(NOW);

    expect(to).toEqual(NOW);
    expect((NOW.getTime() - from.getTime()) / 86_400_000).toBe(30);
  });
});

describe('ownedCardPrices', () => {
  it('R14: devolve a média de cada carta possuída com venda', async () => {
    const { deps } = pricingWith(['messi', 'courtois'], pricesOf([['messi', 425000]]));

    const prices = await ownedCardPrices(deps, COPA, averagePriceWindow(NOW));

    expect([...prices]).toEqual([['messi', 425000]]);
  });

  it('R14: sem carta possuída, nem consulta os preços', async () => {
    const { deps, asked } = pricingWith([], pricesOf([['messi', 425000]]));

    const prices = await ownedCardPrices(deps, COPA, averagePriceWindow(NOW));

    expect(prices.size).toBe(0);
    expect(asked).toEqual([]);
  });
});

describe('estimatedValueOf', () => {
  it('R14: soma as médias das cartas possuídas, em reais com 2 casas', () => {
    expect(
      estimatedValueOf(
        pricesOf([
          ['messi', 425000],
          ['courtois', 38000],
        ]),
      ),
    ).toBe('4630.00');
  });

  it('R14: sem venda, o valor estimado é zero', () => {
    expect(estimatedValueOf(new Map())).toBe('0.00');
  });
});

describe('topHighlights', () => {
  it('CA15: mostra as três de maior média, da maior para a menor', () => {
    const cards = ['a', 'b', 'c', 'd'].map((id, index) => candidate(id, String(index + 1)));
    const prices = pricesOf([
      ['a', 1000],
      ['b', 5000],
      ['c', 3000],
      ['d', 2000],
    ]);

    const highlights = topHighlights(cards, prices);

    expect(highlights.map(({ cardId, averagePrice }) => [cardId, averagePrice])).toEqual([
      ['b', '50.00'],
      ['c', '30.00'],
      ['d', '20.00'],
    ]);
  });

  it('CA15: no empate, vem antes a de menor número, em ordem natural', () => {
    const cards = [candidate('dez', '10'), candidate('sem-numero', null), candidate('dois', '2')];
    const prices = pricesOf([
      ['dez', 5000],
      ['sem-numero', 5000],
      ['dois', 5000],
    ]);

    expect(topHighlights(cards, prices).map(({ cardId }) => cardId)).toEqual([
      'dois',
      'dez',
      'sem-numero',
    ]);
  });

  it('CA15: com o mesmo número e o mesmo preço, desempata pelo id', () => {
    const cards = [candidate('b', null), candidate('a', null)];
    const prices = pricesOf([
      ['a', 100],
      ['b', 100],
    ]);

    expect(topHighlights(cards, prices).map(({ cardId }) => cardId)).toEqual(['a', 'b']);
  });

  it('CA15: carta sem venda na janela não entra, e com menos de três mostra as que houver', () => {
    const cards = [candidate('messi', '10'), candidate('courtois', '01')];

    const highlights = topHighlights(cards, pricesOf([['messi', 425000]]));

    expect(highlights).toEqual([
      {
        cardId: 'messi',
        name: 'Carta messi',
        number: '10',
        frontImageUrl: null,
        averagePrice: '4250.00',
      },
    ]);
  });
});
