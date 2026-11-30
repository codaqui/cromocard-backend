import type { Prisma } from '@/generated/prisma/client';
import { notDeleted } from '@/shared/utils/soft-delete';

export interface SellerLocation {
  city: string;
  state: string;
}

export const primaryAddressSelect = {
  where: { isPrimary: true, ...notDeleted },
  select: { city: true, state: true },
  take: 1,
} satisfies Prisma.User$addressesArgs;

export function locationOf(addresses: readonly SellerLocation[]): SellerLocation | null {
  return addresses[0] ?? null;
}
