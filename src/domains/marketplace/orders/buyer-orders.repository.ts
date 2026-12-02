import { primaryAddressSelect } from '@/domains/marketplace/listings/seller-location';
import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import type { OrderStatus } from '@/generated/prisma/enums';
import { notDeleted } from '@/shared/utils/soft-delete';

import { PROBLEM_REPORTABLE_STATUSES } from './order-release';

export const orderListSelect = {
  id: true,
  code: true,
  status: true,
  createdAt: true,
  totalAmount: true,
  listing: { select: { card: { select: { name: true, frontImageUrl: true } } } },
  seller: { select: { username: true, name: true } },
} satisfies Prisma.OrderSelect;

export const orderDetailSelect = {
  id: true,
  code: true,
  status: true,
  createdAt: true,
  totalAmount: true,
  itemsAmount: true,
  shippingAmount: true,
  shippingMethod: true,
  trackingCode: true,
  trackingUrl: true,
  cancelReason: true,
  listingId: true,
  paidAt: true,
  shippedAt: true,
  deliveredAt: true,
  releasedAt: true,
  stripeTransferId: true,
  problemReportedAt: true,
  releaseFailedAt: true,
  listing: {
    select: {
      card: {
        select: {
          name: true,
          number: true,
          frontImageUrl: true,
          album: { select: { title: true } },
        },
      },
      condition: { select: { name: true } },
    },
  },
  seller: { select: { username: true, name: true, addresses: primaryAddressSelect } },
  buyer: { select: { name: true } },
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
  payment: { select: { status: true, refundedAt: true } },
} satisfies Prisma.OrderSelect;

export type OrderListRecord = Prisma.OrderGetPayload<{ select: typeof orderListSelect }>;
export type OrderDetailRecord = Prisma.OrderGetPayload<{ select: typeof orderDetailSelect }>;

export interface BuyerOrdersPage {
  buyerId: string;
  status?: OrderStatus;
  skip: number;
  take: number;
}

export interface StatusCount {
  status: OrderStatus;
  count: number;
}

export interface ProblemReport {
  orderId: string;
  buyerId: string;
  description: string;
  reportedAt: Date;
}

export interface BuyerOrdersRepository {
  list(page: BuyerOrdersPage): Promise<OrderListRecord[]>;
  countByStatus(buyerId: string): Promise<StatusCount[]>;
  findDetail(id: string, buyerId: string): Promise<OrderDetailRecord | null>;
  reportProblem(report: ProblemReport): Promise<boolean>;
}

export class PrismaBuyerOrdersRepository implements BuyerOrdersRepository {
  constructor(private readonly prisma: PrismaClient) {}

  list({ buyerId, status, skip, take }: BuyerOrdersPage): Promise<OrderListRecord[]> {
    return this.prisma.order.findMany({
      where: { buyerId, status, ...notDeleted },
      orderBy: [{ createdAt: 'desc' }, { code: 'desc' }],
      skip,
      take,
      select: orderListSelect,
    });
  }

  async countByStatus(buyerId: string): Promise<StatusCount[]> {
    const rows = await this.prisma.order.groupBy({
      by: ['status'],
      where: { buyerId, ...notDeleted },
      _count: { _all: true },
    });
    return rows.map(({ status, _count }) => ({ status, count: _count._all }));
  }

  findDetail(id: string, buyerId: string): Promise<OrderDetailRecord | null> {
    return this.prisma.order.findFirst({
      where: { id, buyerId, ...notDeleted },
      select: orderDetailSelect,
    });
  }

  async reportProblem({
    orderId,
    buyerId,
    description,
    reportedAt,
  }: ProblemReport): Promise<boolean> {
    const { count } = await this.prisma.order.updateMany({
      where: {
        id: orderId,
        buyerId,
        status: { in: PROBLEM_REPORTABLE_STATUSES },
        stripeTransferId: null,
        problemReportedAt: null,
        ...notDeleted,
      },
      data: { problemDescription: description, problemReportedAt: reportedAt },
    });
    return count > 0;
  }
}
