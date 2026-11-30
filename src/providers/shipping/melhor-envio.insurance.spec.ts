import { describe, expect, it } from 'vitest';

import {
  insuranceValueInReais,
  NON_COMMERCIAL_INSURANCE_CAP_IN_CENTS,
} from './melhor-envio.insurance';

describe('insuranceValueInReais', () => {
  it('segura a carta pelo valor declarado até R$ 1.000,00', () => {
    expect(insuranceValueInReais(15_000)).toBe(150);
    expect(insuranceValueInReais(NON_COMMERCIAL_INSURANCE_CAP_IN_CENTS)).toBe(1000);
  });

  it('limita a R$ 1.000,00 o seguro da carta mais cara, o teto do envio não comercial no Melhor Envio', () => {
    expect(insuranceValueInReais(125_000)).toBe(1000);
    expect(insuranceValueInReais(480_000)).toBe(1000);
  });
});
