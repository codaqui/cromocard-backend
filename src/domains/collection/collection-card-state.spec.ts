import { describe, expect, it } from 'vitest';

import type { CollectionCardStatus } from '@/generated/prisma/enums';

import {
  type CardHolding,
  decrement,
  holdingOf,
  markAs,
  NOT_HELD,
  removeAll,
  withQuantity,
} from './collection-card-state';

const MISSING: CardHolding = { status: 'MISSING', quantity: 0 };
const OWNED: CardHolding = { status: 'OWNED', quantity: 1 };
const DUPLICATE: CardHolding = { status: 'DUPLICATE', quantity: 3 };

describe('holdingOf', () => {
  it('L3: a carta nunca marcada conta como faltante com 0', () => {
    expect(holdingOf(null)).toEqual(NOT_HELD);
  });

  it('L3: a marcação excluída (álbum removido e adicionado de novo) conta como faltante', () => {
    expect(holdingOf({ status: 'DUPLICATE', quantity: 3, deletedAt: new Date() })).toEqual(MISSING);
  });

  it('L4: a faltante vale 0 mesmo com a quantidade gravada (o seed grava MISSING com 1)', () => {
    expect(holdingOf({ status: 'MISSING', quantity: 1, deletedAt: null })).toEqual(MISSING);
  });

  it('L4: a possuída e a repetida trazem as unidades gravadas', () => {
    expect(holdingOf({ status: 'OWNED', quantity: 1, deletedAt: null })).toEqual(OWNED);
    expect(holdingOf({ status: 'DUPLICATE', quantity: 3, deletedAt: null })).toEqual(DUPLICATE);
  });
});

describe('markAs', () => {
  const TWO_COPIES: CardHolding = { status: 'DUPLICATE', quantity: 2 };

  it.each<{
    name: string;
    current: CardHolding;
    status: CollectionCardStatus;
    expected: CardHolding;
  }>([
    {
      name: 'CA1: Possuo na faltante grava 1 unidade',
      current: MISSING,
      status: 'OWNED',
      expected: OWNED,
    },
    {
      name: 'CA11: Possuo na repetida de 3 volta a 1 unidade',
      current: DUPLICATE,
      status: 'OWNED',
      expected: OWNED,
    },
    {
      name: 'CA3: Falta na possuída zera a quantidade',
      current: OWNED,
      status: 'MISSING',
      expected: MISSING,
    },
    {
      name: 'L7: Falta na repetida zera tudo, sem confirmação',
      current: DUPLICATE,
      status: 'MISSING',
      expected: MISSING,
    },
    {
      name: 'CA5: Repetida na possuída leva a 2 unidades',
      current: OWNED,
      status: 'DUPLICATE',
      expected: TWO_COPIES,
    },
    {
      name: 'CA6: Repetida na faltante passa por possuo e fica com 2',
      current: MISSING,
      status: 'DUPLICATE',
      expected: TWO_COPIES,
    },
  ])('$name', ({ current, status, expected }) => {
    expect(markAs(current, status)).toEqual(expected);
  });

  it.each<[string, CardHolding, CollectionCardStatus]>([
    ['R14: Possuo na carta já possuída', OWNED, 'OWNED'],
    ['R5: Falta na carta já faltante', MISSING, 'MISSING'],
    ['R15: Repetida na carta já repetida (mais unidades entram pelo "+")', DUPLICATE, 'DUPLICATE'],
  ])('%s responde 422 CARD_STATUS_UNCHANGED', (_name, current, status) => {
    expect(() => markAs(current, status)).toThrow(
      expect.objectContaining({ statusCode: 422, code: 'CARD_STATUS_UNCHANGED' }),
    );
  });
});

describe('withQuantity', () => {
  it('CCD017 CA1 e CA6: de 1 para 2 unidades, a possuída vira repetida', () => {
    expect(withQuantity(OWNED, 2)).toEqual({ status: 'DUPLICATE', quantity: 2 });
  });

  it('CCD017 R3: a repetida volta a possuída com 1 unidade e guarda o valor digitado', () => {
    expect(withQuantity(DUPLICATE, 1)).toEqual(OWNED);
    expect(withQuantity(DUPLICATE, 999)).toEqual({ status: 'DUPLICATE', quantity: 999 });
  });

  it('CCD017 R3: a mesma quantidade grava de novo, sem erro', () => {
    expect(withQuantity(OWNED, 1)).toEqual(OWNED);
  });

  it('CCD017 CA7: na carta faltante responde 422 CARD_NOT_OWNED', () => {
    expect(() => withQuantity(MISSING, 2)).toThrow(
      expect.objectContaining({ statusCode: 422, code: 'CARD_NOT_OWNED' }),
    );
  });
});

describe('decrement (CCD018)', () => {
  it('CA1: o "−" em "Qtd: 3" deixa 2 unidades, ainda repetida', () => {
    expect(decrement(DUPLICATE)).toEqual({ status: 'DUPLICATE', quantity: 2 });
  });

  it('CA9: o "−" na repetida de 2 volta a possuída com 1 unidade', () => {
    expect(decrement({ status: 'DUPLICATE', quantity: 2 })).toEqual(OWNED);
  });

  it('CA2: o "−" na possuída com 1 deixa a carta faltante com 0', () => {
    expect(decrement(OWNED)).toEqual(MISSING);
  });

  it('CA4: o "−" na carta já com 0 responde 422 QUANTITY_ALREADY_ZERO', () => {
    expect(() => decrement(MISSING)).toThrow(
      expect.objectContaining({ statusCode: 422, code: 'QUANTITY_ALREADY_ZERO' }),
    );
  });
});

describe('removeAll (CCD018)', () => {
  it('CA3: a lixeira em "Qtd: 3" deixa a carta faltante com 0', () => {
    expect(removeAll(DUPLICATE)).toEqual(MISSING);
    expect(removeAll(OWNED)).toEqual(MISSING);
  });

  it('CA4: a lixeira na carta já com 0 responde 422 QUANTITY_ALREADY_ZERO', () => {
    expect(() => removeAll(MISSING)).toThrow(
      expect.objectContaining({ statusCode: 422, code: 'QUANTITY_ALREADY_ZERO' }),
    );
  });
});
