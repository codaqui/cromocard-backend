import type { OrderStatus } from '@/generated/prisma/enums';
import { DAY_IN_MS } from '@/shared/utils/time-zone';

export const SHIPPING_DEADLINE_DAYS = 2;

export interface ShipmentState {
  status: OrderStatus;
  paidAt: Date | null;
}

export function shipByOf(paidAt: Date): Date {
  return new Date(paidAt.getTime() + SHIPPING_DEADLINE_DAYS * DAY_IN_MS);
}

export function isShipmentLate({ status, paidAt }: ShipmentState, now: Date): boolean {
  if (status !== 'PAID' || !paidAt) return false;
  return now.getTime() > shipByOf(paidAt).getTime();
}
