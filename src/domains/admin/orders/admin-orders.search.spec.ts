import { describe, expect, it } from 'vitest';

import { orderSearchOf } from './admin-orders.search';

describe('orderSearchOf (CCD111, R6)', () => {
  it.each(['#PED-00010', 'PED-00010', 'ped-00010', '10', '  #PED-10  '])(
    'CA2: reconhece "%s" como o pedido 10 e continua buscando o texto',
    (query) => {
      expect(orderSearchOf(query)).toEqual({ code: 10, text: query.trim() });
    },
  );

  it('CA9: "PED-99999" vira o número 99999, sem diferenciar maiúsculas', () => {
    expect(orderSearchOf('PED-99999')).toEqual({ code: 99999, text: 'PED-99999' });
  });

  it.each(['elisa_tcg', 'Carla Souza', 'PED-', '#', '1234567890', 'PED-12a'])(
    'busca "%s" só pelo texto, sem número de pedido',
    (query) => {
      expect(orderSearchOf(query)).toEqual({ text: query });
    },
  );
});
