import { shipByOf } from '@/domains/marketplace/orders/order-deadlines';
import { SINGLE_CARD_PACKAGE } from '@/domains/marketplace/orders/orders.package';
import {
  calculatePlatformFee,
  fromCents,
  platformFeeOf,
  toCents,
} from '@/domains/marketplace/shared/platform-fee';
import type { OrderStatus } from '@/generated/prisma/enums';
import type { ShippingPackage } from '@/providers/shipping/shipping.provider';

import type { SaleDetailRecord, SaleListRecord, SaleStatusCount } from './sales.repository';
import { type SenderField, senderOf } from './sale-sender';
import type { SalesTab } from './sales.validator';

export const TAB_STATUSES: Readonly<Record<SalesTab, OrderStatus[]>> = {
  PAID: ['PAID'],
  SHIPPED: ['SHIPPED'],
  DELIVERED: ['DELIVERED', 'COMPLETED'],
  CANCELED: ['CANCELED'],
};

export const AGENCY_CARRIER = 'Jadlog';

export type TabCounts = Record<SalesTab, number>;

export interface SaleListItem {
  id: string;
  code: number;
  status: OrderStatus;
  createdAt: Date;
  itemsAmount: string;
  shipBy: Date | null;
  trackingCode: string | null;
  trackingUrl: string | null;
  card: {
    name: string;
    number: string | null;
    frontImageUrl: string | null;
    conditionName: string | null;
  };
  buyer: { displayName: string; city: string; state: string };
}

export interface SaleDetail extends SaleListItem {
  shippingMethod: string;
  shippingAmount: string;
  shippingAddress: SaleDetailRecord['shippingAddress'] & { recipientName: string };
  package: ShippingPackage & { declaredValue: string };
  sender: { street: string; number: string; city: string; state: string } | null;
  senderMissing: SenderField[];
  requiresAgency: boolean;
  platformFee: string;
  netAmount: string;
  releaseDays: number;
}

export const requiresAgency = (shippingMethod: string) =>
  carrierOf(shippingMethod) === AGENCY_CARRIER;

export function carrierOf(shippingMethod: string): string {
  return shippingMethod.trim().replace(/\s.*$/, '');
}

export function buyerDisplayNameOf(fullName: string): string {
  const names = fullName.trim().split(/\s+/);
  const last = names.pop();
  if (!last || names.length === 0) return fullName.trim();
  return `${names.join(' ')} ${last.charAt(0).toUpperCase()}.`;
}

export function carriersOf(shippingMethods: readonly string[]): string[] {
  return [...new Set(shippingMethods.map(carrierOf))];
}

export function retainedAmountOf(itemsAmounts: readonly string[]): string {
  const netCents = itemsAmounts
    .map(toCents)
    .reduce((total, cents) => total + cents - platformFeeOf(cents), 0n);
  return fromCents(netCents);
}

export function toTabCounts(rows: readonly SaleStatusCount[]): TabCounts {
  const countOf = (statuses: OrderStatus[]) =>
    rows
      .filter(({ status }) => statuses.includes(status))
      .reduce((sum, { count }) => sum + count, 0);
  return {
    PAID: countOf(TAB_STATUSES.PAID),
    SHIPPED: countOf(TAB_STATUSES.SHIPPED),
    DELIVERED: countOf(TAB_STATUSES.DELIVERED),
    CANCELED: countOf(TAB_STATUSES.CANCELED),
  };
}

export function toSaleListItem(sale: SaleListRecord): SaleListItem {
  const { listing, buyer, shippingAddress } = sale;
  return {
    id: sale.id,
    code: sale.code,
    status: sale.status,
    createdAt: sale.createdAt,
    itemsAmount: sale.itemsAmount.toFixed(2),
    shipBy: sale.paidAt ? shipByOf(sale.paidAt) : null,
    trackingCode: sale.trackingCode,
    trackingUrl: sale.trackingUrl,
    card: { ...listing.card, conditionName: listing.condition?.name ?? null },
    buyer: {
      displayName: buyerDisplayNameOf(buyer.name),
      city: shippingAddress.city,
      state: shippingAddress.state,
    },
  };
}

function senderDisplayOf(sale: SaleDetailRecord) {
  const { address, missing } = senderOf(sale.seller);
  const sender = address
    ? { street: address.street, number: address.number, city: address.city, state: address.state }
    : null;
  return { sender, senderMissing: missing };
}

export function toSaleDetail(sale: SaleDetailRecord, releaseDays: number): SaleDetail {
  const itemsAmount = sale.itemsAmount.toFixed(2);
  return {
    ...toSaleListItem(sale),
    shippingMethod: sale.shippingMethod,
    shippingAmount: sale.shippingAmount.toFixed(2),
    shippingAddress: { ...sale.shippingAddress, recipientName: sale.buyer.name },
    package: { ...SINGLE_CARD_PACKAGE, declaredValue: itemsAmount },
    ...senderDisplayOf(sale),
    requiresAgency: requiresAgency(sale.shippingMethod),
    ...calculatePlatformFee(itemsAmount),
    releaseDays,
  };
}
