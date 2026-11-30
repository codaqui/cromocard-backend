import { describe, expect, it } from 'vitest';

import { Prisma } from '@/generated/prisma/client';

import { centsToDecimal, decimalToCents } from './money';

describe('money', () => {
  it('R8: converte centavos em reais sem ponto flutuante', () => {
    expect(centsToDecimal(3840).toFixed(2)).toBe('38.40');
    expect(centsToDecimal(10).toFixed(2)).toBe('0.10');
  });

  it('R8: converte o preço da carta em centavos para o valor declarado', () => {
    expect(decimalToCents(new Prisma.Decimal('1750.29'))).toBe(175029);
  });
});
