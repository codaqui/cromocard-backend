import { Prisma } from '@/generated/prisma/client';

const CENTS_PER_REAL = 100;

export function centsToDecimal(cents: number): Prisma.Decimal {
  return new Prisma.Decimal(cents).dividedBy(CENTS_PER_REAL);
}

export function decimalToCents(value: Prisma.Decimal): number {
  return value.times(CENTS_PER_REAL).toNumber();
}
