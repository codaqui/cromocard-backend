const CENTS_PER_REAL = 100;

export const NON_COMMERCIAL_INSURANCE_CAP_IN_CENTS = 100_000;

export function insuranceValueInReais(declaredValueInCents: number): number {
  return Math.min(declaredValueInCents, NON_COMMERCIAL_INSURANCE_CAP_IN_CENTS) / CENTS_PER_REAL;
}
