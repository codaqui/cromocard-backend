import { locationOf } from '@/domains/marketplace/listings/seller-location';
import { OrderStatus, PaymentStatus } from '@/generated/prisma/enums';

import type { OrderDetailRecord, OrderListRecord, StatusCount } from './buyer-orders.repository';
import type { OrderRelease } from './order-release';

export type StatusCounts = Record<OrderStatus | 'ALL', number>;

export interface OrderListItem {
  id: string;
  code: number;
  status: OrderStatus;
  createdAt: Date;
  totalAmount: string;
  card: { name: string; frontImageUrl: string | null };
  seller: { username: string | null; name: string };
}

export interface OrderDetail extends OrderRelease {
  id: string;
  code: number;
  status: OrderStatus;
  createdAt: Date;
  cardName: string;
  listingId: string;
  totalAmount: string;
  itemsAmount: string;
  shippingAmount: string;
  shippingMethod: string;
  trackingCode: string | null;
  trackingUrl: string | null;
  cancelReason: string | null;
  card: CardOfOrder;
  seller: SellerOfOrder;
  buyerName: string;
  shippingAddress: OrderDetailRecord['shippingAddress'];
  timeline: Timeline;
  refunded: boolean;
  refundedAt: Date | null;
  problemReportedAt: Date | null;
}

interface CardOfOrder {
  name: string;
  number: string | null;
  frontImageUrl: string | null;
  albumName: string | null;
  condition: string | null;
}

interface SellerOfOrder {
  username: string | null;
  name: string;
  city: string | null;
  state: string | null;
}

interface Timeline {
  paidAt: Date | null;
  shippedAt: Date | null;
  deliveredAt: Date | null;
  releasedAt: Date | null;
}

const money = (value: { toFixed(digits: number): string }) => value.toFixed(2);

export function toStatusCounts(rows: StatusCount[]): StatusCounts {
  const counts = Object.fromEntries(Object.values(OrderStatus).map((status) => [status, 0]));
  rows.forEach(({ status, count }) => (counts[status] = count));
  const all = rows.reduce((sum, { count }) => sum + count, 0);
  return { ...counts, ALL: all } as StatusCounts;
}

export function toOrderListItem({
  listing,
  totalAmount,
  ...order
}: OrderListRecord): OrderListItem {
  return { ...order, totalAmount: money(totalAmount), card: listing.card };
}

const cardOf = ({ card, condition }: OrderDetailRecord['listing']): CardOfOrder => ({
  name: card.name,
  number: card.number,
  frontImageUrl: card.frontImageUrl,
  albumName: card.album?.title ?? null,
  condition: condition?.name ?? null,
});

const sellerOf = ({ addresses, ...seller }: OrderDetailRecord['seller']): SellerOfOrder => {
  const location = locationOf(addresses);
  return { ...seller, city: location?.city ?? null, state: location?.state ?? null };
};

const timelineOf = (order: OrderDetailRecord): Timeline => ({
  paidAt: order.paidAt,
  shippedAt: order.shippedAt,
  deliveredAt: order.deliveredAt,
  releasedAt: order.releasedAt,
});

const refundOf = ({ payment }: OrderDetailRecord) => ({
  refunded: payment?.status === PaymentStatus.REFUNDED,
  refundedAt: payment?.refundedAt ?? null,
});

const fieldsOf = (order: OrderDetailRecord) => ({
  id: order.id,
  code: order.code,
  status: order.status,
  createdAt: order.createdAt,
  listingId: order.listingId,
  shippingMethod: order.shippingMethod,
  trackingCode: order.trackingCode,
  trackingUrl: order.trackingUrl,
  cancelReason: order.cancelReason,
  shippingAddress: order.shippingAddress,
  problemReportedAt: order.problemReportedAt,
});

const amountsOf = (order: OrderDetailRecord) => ({
  totalAmount: money(order.totalAmount),
  itemsAmount: money(order.itemsAmount),
  shippingAmount: money(order.shippingAmount),
});

export function toOrderDetail(order: OrderDetailRecord, release: OrderRelease): OrderDetail {
  return {
    ...fieldsOf(order),
    ...amountsOf(order),
    ...release,
    ...refundOf(order),
    cardName: order.listing.card.name,
    card: cardOf(order.listing),
    seller: sellerOf(order.seller),
    buyerName: order.buyer.name,
    timeline: timelineOf(order),
  };
}
