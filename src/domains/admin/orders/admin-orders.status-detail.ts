import { isShipmentLate, shipByOf } from '@/domains/marketplace/orders/order-deadlines';
import {
  isReleasePending,
  PROBLEM_REPORTABLE_STATUSES,
  releaseOf,
} from '@/domains/marketplace/orders/order-release';
import { RESERVATION_MINUTES } from '@/domains/marketplace/orders/orders.service';
import { OrderStatus, PaymentStatus } from '@/generated/prisma/enums';
import { DAY_IN_MS } from '@/shared/utils/time-zone';

const MINUTE_IN_MS = 60 * 1000;

const CANCELLABLE_STATUSES: readonly OrderStatus[] = [
  OrderStatus.PAID,
  OrderStatus.SHIPPED,
  OrderStatus.DELIVERED,
];

const CLOSED_STATUSES: readonly OrderStatus[] = [OrderStatus.COMPLETED, OrderStatus.CANCELED];

export interface StatusSource {
  status: OrderStatus;
  createdAt: Date;
  paidAt: Date | null;
  shippingLabelId: string | null;
  shippingMethod: string;
  deliveredAt: Date | null;
  releasedAt: Date | null;
  stripeTransferId: string | null;
  problemReportedAt: Date | null;
  releaseFailedAt: Date | null;
  payment: { status: PaymentStatus } | null;
}

export interface StatusContext {
  now: Date;
  releaseDays: number;
}

export type StatusDetail =
  | { kind: 'RESERVED_UNTIL'; at: Date }
  | { kind: 'SHIP_BY'; at: Date }
  | { kind: 'NO_LABEL_FOR'; days: number }
  | { kind: 'SHIPPED_VIA'; service: string }
  | { kind: 'RELEASES_ON'; at: Date }
  | { kind: 'TRANSFER_FAILED' }
  | { kind: 'RELEASED_ON'; at: Date }
  | { kind: 'REFUNDED' };

export interface OrderBadges {
  late: boolean;
  releasePending: boolean;
  problemReported: boolean;
}

export interface OrderActions {
  canCancel: boolean;
  canRelease: boolean;
}

type DetailRule = (order: StatusSource, context: StatusContext) => StatusDetail | null;

const reservedUntil: DetailRule = ({ createdAt }) => ({
  kind: 'RESERVED_UNTIL',
  at: new Date(createdAt.getTime() + RESERVATION_MINUTES * MINUTE_IN_MS),
});

const paidDetail: DetailRule = (order, { now }) => {
  if (!order.paidAt) return null;
  if (!isShipmentLate(order, now)) return { kind: 'SHIP_BY', at: shipByOf(order.paidAt) };
  return {
    kind: 'NO_LABEL_FOR',
    days: Math.floor((now.getTime() - order.paidAt.getTime()) / DAY_IN_MS),
  };
};

const deliveredDetail: DetailRule = (order, { releaseDays }) => {
  if (isReleasePending(order)) return { kind: 'TRANSFER_FAILED' };
  const { releaseAt } = releaseOf(order, releaseDays);
  return releaseAt ? { kind: 'RELEASES_ON', at: releaseAt } : null;
};

const DETAIL_RULES: Readonly<Record<OrderStatus, DetailRule>> = {
  AWAITING_PAYMENT: reservedUntil,
  PAID: paidDetail,
  SHIPPED: ({ shippingMethod }) => ({ kind: 'SHIPPED_VIA', service: shippingMethod }),
  DELIVERED: deliveredDetail,
  COMPLETED: ({ releasedAt }) => (releasedAt ? { kind: 'RELEASED_ON', at: releasedAt } : null),
  CANCELED: ({ payment }) =>
    payment?.status === PaymentStatus.REFUNDED ? { kind: 'REFUNDED' } : null,
};

export function statusDetailOf(order: StatusSource, context: StatusContext): StatusDetail | null {
  return DETAIL_RULES[order.status](order, context);
}

export function isProblemReported({ status, problemReportedAt }: StatusSource): boolean {
  return problemReportedAt !== null && PROBLEM_REPORTABLE_STATUSES.includes(status);
}

export function badgesOf(order: StatusSource, now: Date): OrderBadges {
  return {
    late: isShipmentLate(order, now),
    releasePending: isReleasePending(order),
    problemReported: isProblemReported(order),
  };
}

export const isClosed = (status: OrderStatus): boolean => CLOSED_STATUSES.includes(status);

export const isCancellable = (status: OrderStatus): boolean =>
  CANCELLABLE_STATUSES.includes(status);

export const isReleasable = (status: OrderStatus): boolean => status === OrderStatus.DELIVERED;

export function actionsOf(status: OrderStatus): OrderActions {
  return { canCancel: isCancellable(status), canRelease: isReleasable(status) };
}
