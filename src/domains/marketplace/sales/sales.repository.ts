import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import type { OrderStatus } from '@/generated/prisma/enums';
import { notDeleted } from '@/shared/utils/soft-delete';

import { senderSelect } from './sale-sender';

const cardSelect = {
  select: {
    card: { select: { name: true, number: true, frontImageUrl: true } },
    condition: { select: { name: true } },
  },
} satisfies Prisma.ListingDefaultArgs;

export const saleListSelect = {
  id: true,
  code: true,
  status: true,
  createdAt: true,
  itemsAmount: true,
  paidAt: true,
  trackingCode: true,
  trackingUrl: true,
  listing: cardSelect,
  buyer: { select: { name: true } },
  shippingAddress: { select: { city: true, state: true } },
} satisfies Prisma.OrderSelect;

export const saleDetailSelect = {
  ...saleListSelect,
  shippingMethod: true,
  shippingAmount: true,
  shippingAddress: {
    select: {
      street: true,
      number: true,
      complement: true,
      neighborhood: true,
      city: true,
      state: true,
      zipCode: true,
    },
  },
  seller: { select: senderSelect },
} satisfies Prisma.OrderSelect;

export type SaleListRecord = Prisma.OrderGetPayload<{ select: typeof saleListSelect }>;
export type SaleDetailRecord = Prisma.OrderGetPayload<{ select: typeof saleDetailSelect }>;

export interface SalesPage {
  sellerId: string;
  statuses: OrderStatus[];
  since: Date;
  skip: number;
  take: number;
}

export interface SaleStatusCount {
  status: OrderStatus;
  count: number;
}

export interface SalesRepository {
  list(page: SalesPage): Promise<SaleListRecord[]>;
  countByStatus(sellerId: string, since?: Date): Promise<SaleStatusCount[]>;
  inTransitMethods(sellerId: string): Promise<string[]>;
  countDeliveredSince(sellerId: string, since: Date): Promise<number>;
  retainedItemsAmounts(sellerId: string): Promise<string[]>;
  findDetail(id: string, sellerId: string): Promise<SaleDetailRecord | null>;
}

const VISIBLE_TO_SELLER = { not: 'AWAITING_PAYMENT' } as const;
const DELIVERED_STATUSES: OrderStatus[] = ['DELIVERED', 'COMPLETED'];
const RETAINED_STATUSES: OrderStatus[] = ['PAID', 'SHIPPED', 'DELIVERED'];

export class PrismaSalesRepository implements SalesRepository {
  constructor(private readonly prisma: PrismaClient) {}

  list({ sellerId, statuses, since, skip, take }: SalesPage): Promise<SaleListRecord[]> {
    return this.prisma.order.findMany({
      where: { sellerId, status: { in: statuses }, createdAt: { gte: since }, ...notDeleted },
      orderBy: [{ createdAt: 'desc' }, { code: 'desc' }],
      skip,
      take,
      select: saleListSelect,
    });
  }

  async countByStatus(sellerId: string, since?: Date): Promise<SaleStatusCount[]> {
    const rows = await this.prisma.order.groupBy({
      by: ['status'],
      where: { sellerId, status: VISIBLE_TO_SELLER, createdAt: { gte: since }, ...notDeleted },
      _count: { _all: true },
    });
    return rows.map(({ status, _count }) => ({ status, count: _count._all }));
  }

  async inTransitMethods(sellerId: string): Promise<string[]> {
    const rows = await this.prisma.order.findMany({
      where: { sellerId, status: 'SHIPPED', ...notDeleted },
      distinct: ['shippingMethod'],
      orderBy: { shippingMethod: 'asc' },
      select: { shippingMethod: true },
    });
    return rows.map(({ shippingMethod }) => shippingMethod);
  }

  countDeliveredSince(sellerId: string, since: Date): Promise<number> {
    return this.prisma.order.count({
      where: {
        sellerId,
        status: { in: DELIVERED_STATUSES },
        deliveredAt: { gte: since },
        ...notDeleted,
      },
    });
  }

  async retainedItemsAmounts(sellerId: string): Promise<string[]> {
    const rows = await this.prisma.order.findMany({
      where: { sellerId, status: { in: RETAINED_STATUSES }, ...notDeleted },
      select: { itemsAmount: true },
    });
    return rows.map(({ itemsAmount }) => itemsAmount.toFixed(2));
  }

  findDetail(id: string, sellerId: string): Promise<SaleDetailRecord | null> {
    return this.prisma.order.findFirst({
      where: { id, sellerId, status: VISIBLE_TO_SELLER, ...notDeleted },
      select: saleDetailSelect,
    });
  }
}
