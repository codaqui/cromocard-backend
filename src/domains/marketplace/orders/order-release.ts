import { OrderStatus } from '@/generated/prisma/enums';

const DAY_IN_MS = 24 * 60 * 60 * 1000;

export interface ReleasableOrder {
  status: OrderStatus;
  deliveredAt: Date | null;
}

export interface OrderRelease {
  releaseAt: Date | null;
  canConfirmReceipt: boolean;
}

const NOT_RELEASABLE: OrderRelease = { releaseAt: null, canConfirmReceipt: false };

export function releaseOf({ status, deliveredAt }: ReleasableOrder, days: number): OrderRelease {
  if (status !== OrderStatus.DELIVERED || !deliveredAt) return NOT_RELEASABLE;
  return { releaseAt: new Date(deliveredAt.getTime() + days * DAY_IN_MS), canConfirmReceipt: true };
}
