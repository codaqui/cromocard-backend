import type { OrderStatus } from '@/generated/prisma/enums';
import { DAY_IN_MS } from '@/shared/utils/time-zone';

export const SHIPPING_DEADLINE_DAYS = 2;
const HOUR_IN_MS = 60 * 60 * 1000;

export interface ShipmentState {
  status: OrderStatus;
  paidAt: Date | null;
  shippingLabelId: string | null;
}

export function shipByOf(paidAt: Date): Date {
  return new Date(paidAt.getTime() + SHIPPING_DEADLINE_DAYS * DAY_IN_MS);
}

export function hoursLeftOf(shipBy: Date, now: Date): number {
  return Math.max(0, Math.floor((shipBy.getTime() - now.getTime()) / HOUR_IN_MS));
}

export function isShipmentLate(
  { status, paidAt, shippingLabelId }: ShipmentState,
  now: Date,
): boolean {
  if (status !== 'PAID' || shippingLabelId || !paidAt) return false;
  return now.getTime() > shipByOf(paidAt).getTime();
}
