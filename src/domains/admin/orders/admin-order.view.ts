import { releaseOf } from '@/domains/marketplace/orders/order-release';
import {
  calculatePlatformFee,
  fromCents,
  type PlatformFeeBreakdown,
  toCents,
} from '@/domains/marketplace/shared/platform-fee';
import { OrderStatus, StripeAccountStatus } from '@/generated/prisma/enums';

import type {
  AdminOrderListRecord,
  AdminOrderRecord,
  TabCountRows,
} from './admin-orders.repository';
import {
  actionsOf,
  badgesOf,
  type OrderActions,
  type OrderBadges,
  type StatusContext,
  type StatusDetail,
  statusDetailOf,
} from './admin-orders.status-detail';
import type { AdminOrderTab } from './admin-orders.validator';

export type TabCounts = Record<AdminOrderTab, number>;

export interface AdminOrderPerson {
  id: string;
  name: string;
  username: string | null;
}

export interface AdminOrderListItem extends OrderBadges {
  id: string;
  code: number;
  createdAt: Date;
  status: OrderStatus;
  card: { name: string; frontImageUrl: string | null };
  buyer: AdminOrderPerson;
  seller: AdminOrderPerson;
  totalAmount: string;
  statusDetail: StatusDetail | null;
}

export interface AdminOrderDetail extends AdminOrderListItem {
  card: AdminOrderListItem['card'] & {
    category: string | null;
    album: string | null;
    condition: string;
  };
  seller: AdminOrderPerson & { stripeAccountReady: boolean };
  timeline: {
    paidAt: Date | null;
    shippedAt: Date | null;
    deliveredAt: Date | null;
    releaseAt: Date | null;
    releasedAt: Date | null;
    canceledAt: Date | null;
  };
  releaseDays: number;
  payment: {
    itemsAmount: string;
    shippingAmount: string;
    shippingMethod: string;
    totalAmount: string;
    platformFee: string;
    sellerNetAmount: string;
    chargeId: string | null;
    transferId: string | null;
  };
  shipping: { method: string; trackingCode: string | null; trackingUrl: string | null };
  problem: { description: string; reportedAt: Date } | null;
  cancelReason: string | null;
  actions: OrderActions;
}

const money = (value: { toFixed(digits: number): string }) => value.toFixed(2);

const personOf = ({ id, name, username }: AdminOrderPerson): AdminOrderPerson => ({
  id,
  name,
  username,
});

export function tabCountsOf({ statuses, problemReported }: TabCountRows): TabCounts {
  const counts = Object.fromEntries(Object.values(OrderStatus).map((status) => [status, 0]));
  statuses.forEach(({ status, count }) => (counts[status] = count));
  const all = statuses.reduce((sum, { count }) => sum + count, 0);
  return { ...counts, ALL: all, PROBLEM_REPORTED: problemReported } as TabCounts;
}

export function toAdminOrderListItem(
  order: AdminOrderListRecord,
  context: StatusContext,
): AdminOrderListItem {
  return {
    id: order.id,
    code: order.code,
    createdAt: order.createdAt,
    status: order.status,
    card: { name: order.listing.card.name, frontImageUrl: order.listing.card.frontImageUrl },
    buyer: personOf(order.buyer),
    seller: personOf(order.seller),
    totalAmount: money(order.totalAmount),
    ...badgesOf(order, context.now),
    statusDetail: statusDetailOf(order, context),
  };
}

function cardOf({ card, condition }: AdminOrderRecord['listing']): AdminOrderDetail['card'] {
  return {
    name: card.name,
    frontImageUrl: card.frontImageUrl,
    category: card.album?.category?.name ?? card.category?.name ?? null,
    album: card.album?.title ?? null,
    condition: condition?.name ?? '',
  };
}

function feeOf({ itemsAmount, platformFee }: AdminOrderRecord): PlatformFeeBreakdown {
  const items = money(itemsAmount);
  if (!platformFee) return calculatePlatformFee(items);
  const fee = money(platformFee);
  return { platformFee: fee, netAmount: fromCents(toCents(items) - toCents(fee)) };
}

function paymentOf(order: AdminOrderRecord): AdminOrderDetail['payment'] {
  const { platformFee, netAmount } = feeOf(order);
  return {
    itemsAmount: money(order.itemsAmount),
    shippingAmount: money(order.shippingAmount),
    shippingMethod: order.shippingMethod,
    totalAmount: money(order.totalAmount),
    platformFee,
    sellerNetAmount: netAmount,
    chargeId: order.payment?.chargeId ?? null,
    transferId: order.stripeTransferId,
  };
}

function timelineOf(order: AdminOrderRecord, releaseDays: number): AdminOrderDetail['timeline'] {
  return {
    paidAt: order.paidAt,
    shippedAt: order.shippedAt,
    deliveredAt: order.deliveredAt,
    releaseAt: releaseOf(order, releaseDays).releaseAt,
    releasedAt: order.releasedAt,
    canceledAt: order.payment?.refundedAt ?? null,
  };
}

function problemOf({ problemDescription, problemReportedAt }: AdminOrderRecord) {
  if (!problemDescription || !problemReportedAt) return null;
  return { description: problemDescription, reportedAt: problemReportedAt };
}

export function toAdminOrderDetail(
  order: AdminOrderRecord,
  context: StatusContext,
): AdminOrderDetail {
  return {
    ...toAdminOrderListItem(order, context),
    card: cardOf(order.listing),
    seller: {
      ...personOf(order.seller),
      stripeAccountReady: order.seller.stripeAccountStatus === StripeAccountStatus.READY,
    },
    timeline: timelineOf(order, context.releaseDays),
    releaseDays: context.releaseDays,
    payment: paymentOf(order),
    shipping: {
      method: order.shippingMethod,
      trackingCode: order.trackingCode,
      trackingUrl: order.trackingUrl,
    },
    problem: problemOf(order),
    cancelReason: order.cancelReason,
    actions: actionsOf(order.status),
  };
}
