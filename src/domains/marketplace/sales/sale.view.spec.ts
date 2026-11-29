import { describe, expect, it } from 'vitest';

import {
  buyerDisplayNameOf,
  carrierOf,
  carriersOf,
  retainedAmountOf,
  toTabCounts,
} from './sale.view';

describe('sale.view (CCD109)', () => {
  it.each([
    ['Ana Beatriz Lima', 'Ana Beatriz L.'],
    ['Pedro Henrique Santos', 'Pedro Henrique S.'],
    ['  Juliana   moraes ', 'Juliana M.'],
    ['Cher', 'Cher'],
  ])('CA22: mostra "%s" como "%s"', (name, displayName) => {
    expect(buyerDisplayNameOf(name)).toBe(displayName);
  });

  it('a transportadora é a primeira palavra do frete', () => {
    expect(carrierOf('Correios SEDEX')).toBe('Correios');
    expect(carriersOf(['Correios PAC', 'Correios SEDEX', 'Jadlog .Package'])).toEqual([
      'Correios',
      'Jadlog',
    ]);
  });

  it('CA14: o valor retido soma a carta menos a taxa de 5% de cada pedido, com a taxa arredondada para baixo em cada um', () => {
    expect(retainedAmountOf(['1750.00', '0.30', '0.30'])).toBe('1663.08');
    expect(retainedAmountOf([])).toBe('0.00');
  });

  it('as abas contam só os status delas', () => {
    expect(
      toTabCounts([
        { status: 'DELIVERED', count: 2 },
        { status: 'COMPLETED', count: 3 },
        { status: 'PAID', count: 1 },
      ]),
    ).toEqual({ PAID: 1, SHIPPED: 0, DELIVERED: 5, CANCELED: 0 });
  });
});
