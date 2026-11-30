import { primaryAddressSelect } from '@/domains/marketplace/listings/seller-location';
import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import type { OrderStatus } from '@/generated/prisma/enums';
import { notDeleted } from '@/shared/utils/soft-delete';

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

export interface BuyerOrdersRepository {
  list(page: BuyerOrdersPage): Promise<OrderListRecord[]>;
  countByStatus(buyerId: string): Promise<StatusCount[]>;
  findDetail(id: string, buyerId: string): Promise<OrderDetailRecord | null>;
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
}
