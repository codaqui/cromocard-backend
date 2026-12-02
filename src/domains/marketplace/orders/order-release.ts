import { OrderStatus } from '@/generated/prisma/enums';
import { DAY_IN_MS } from '@/shared/utils/time-zone';

export interface ReleasableOrder {
  status: OrderStatus;
  deliveredAt: Date | null;
  stripeTransferId: string | null;
  problemReportedAt: Date | null;
  releaseFailedAt: Date | null;
}

export interface OrderRelease {
  releaseAt: Date | null;
  canConfirmReceipt: boolean;
  canReportProblem: boolean;
}

export const PROBLEM_REPORTABLE_STATUSES: OrderStatus[] = [
  OrderStatus.SHIPPED,
  OrderStatus.DELIVERED,
];

export function releaseAtOf(deliveredAt: Date, days: number): Date {
  return new Date(deliveredAt.getTime() + days * DAY_IN_MS);
}

const awaitsTransfer = (order: ReleasableOrder) =>
  order.status === OrderStatus.DELIVERED && !order.stripeTransferId;

const awaitsAutomaticRelease = (order: ReleasableOrder) =>
  awaitsTransfer(order) && !order.problemReportedAt;

function automaticReleaseAt(order: ReleasableOrder, days: number): Date | null {
  const { deliveredAt } = order;
  if (!deliveredAt || !awaitsAutomaticRelease(order)) return null;
  return releaseAtOf(deliveredAt, days);
}

function canReportProblem({ status, stripeTransferId, problemReportedAt }: ReleasableOrder) {
  return PROBLEM_REPORTABLE_STATUSES.includes(status) && !stripeTransferId && !problemReportedAt;
}

export function releaseOf(order: ReleasableOrder, days: number): OrderRelease {
  return {
    releaseAt: automaticReleaseAt(order, days),
    canConfirmReceipt: awaitsTransfer(order) && order.deliveredAt !== null,
    canReportProblem: canReportProblem(order),
  };
}

export function isReleasePending(order: ReleasableOrder): boolean {
  return awaitsAutomaticRelease(order) && order.releaseFailedAt !== null;
}

export function isReleaseDue(order: ReleasableOrder, now: Date, days: number): boolean {
  if (isReleasePending(order)) return true;
  const releaseAt = automaticReleaseAt(order, days);
  return releaseAt !== null && now >= releaseAt;
}
