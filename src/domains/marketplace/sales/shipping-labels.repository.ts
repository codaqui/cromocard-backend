import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import type { Transaction } from '@/lib/transaction';
import { notDeleted } from '@/shared/utils/soft-delete';

import { senderSelect } from './sale-sender';

export const labelOrderSelect = {
  id: true,
  code: true,
  status: true,
  shippingLabelId: true,
  shippingService: true,
  shippingMethod: true,
  itemsAmount: true,
  paidAt: true,
  listing: { select: { card: { select: { name: true, number: true } } } },
  buyer: { select: { name: true, email: true, cpf: true, phone: true } },
  shippingAddress: {
    select: {
      zipCode: true,
      street: true,
      number: true,
      complement: true,
      neighborhood: true,
      city: true,
      state: true,
    },
  },
  seller: { select: senderSelect },
} satisfies Prisma.OrderSelect;

export type LabelOrderRecord = Prisma.OrderGetPayload<{ select: typeof labelOrderSelect }>;

export interface ShippedOrder {
  orderId: string;
  labelId: string;
  trackingCode: string;
  trackingUrl: string;
  shippedAt: Date;
}

export interface PostedShipment {
  labelId: string;
  postedAt: Date;
  trackingCode: string | null;
  trackingUrl: string | null;
}

export const deliveredOrderSelect = {
  id: true,
  code: true,
  status: true,
  deliveredAt: true,
  stripeTransferId: true,
  problemReportedAt: true,
  releaseFailedAt: true,
  listing: { select: { card: { select: { name: true } } } },
  buyer: { select: { name: true, email: true } },
} satisfies Prisma.OrderSelect;

export type DeliveredOrderRecord = Prisma.OrderGetPayload<{ select: typeof deliveredOrderSelect }>;

export interface DeliveredShipment {
  labelId: string;
  deliveredAt: Date;
}

export interface ShippingLabelsRepository {
  lockForLabel(
    tx: Transaction,
    orderId: string,
    sellerId: string,
  ): Promise<LabelOrderRecord | null>;
  markShipped(tx: Transaction, shipped: ShippedOrder): Promise<void>;
  /** Guarda o id da etiqueta já paga, com o pedido ainda `PAID`, para o retry retomá-la. */
  recordLabel(tx: Transaction, orderId: string, labelId: string): Promise<void>;
  findOwned(orderId: string, sellerId: string): Promise<LabelOrderRecord | null>;
  applyPosting(posting: PostedShipment): Promise<boolean>;
  markDelivered(tx: Transaction, delivery: DeliveredShipment): Promise<DeliveredOrderRecord | null>;
}

export class PrismaShippingLabelsRepository implements ShippingLabelsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async lockForLabel(
    tx: Transaction,
    orderId: string,
    sellerId: string,
  ): Promise<LabelOrderRecord | null> {
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId}::uuid AND seller_id = ${sellerId}::uuid FOR UPDATE`;
    return this.ownedBy(tx, orderId, sellerId);
  }

  async markShipped(
    tx: Transaction,
    { orderId, labelId, ...shipment }: ShippedOrder,
  ): Promise<void> {
    await tx.order.update({
      where: { id: orderId },
      data: { status: 'SHIPPED', shippingLabelId: labelId, ...shipment },
    });
  }

  async recordLabel(tx: Transaction, orderId: string, labelId: string): Promise<void> {
    await tx.order.update({ where: { id: orderId }, data: { shippingLabelId: labelId } });
  }

  findOwned(orderId: string, sellerId: string): Promise<LabelOrderRecord | null> {
    return this.ownedBy(this.prisma, orderId, sellerId);
  }

  async applyPosting({
    labelId,
    postedAt,
    trackingCode,
    trackingUrl,
  }: PostedShipment): Promise<boolean> {
    const tracking = trackingCode && trackingUrl ? { trackingCode, trackingUrl } : {};
    const { count } = await this.prisma.order.updateMany({
      where: { shippingLabelId: labelId, status: 'SHIPPED', ...notDeleted },
      data: { shippedAt: postedAt, ...tracking },
    });
    return count > 0;
  }

  async markDelivered(
    tx: Transaction,
    { labelId, deliveredAt }: DeliveredShipment,
  ): Promise<DeliveredOrderRecord | null> {
    const { count } = await tx.order.updateMany({
      where: { shippingLabelId: labelId, status: 'SHIPPED', ...notDeleted },
      data: { status: 'DELIVERED', deliveredAt },
    });
    if (count === 0) return null;
    return tx.order.findFirst({
      where: { shippingLabelId: labelId, status: 'DELIVERED', ...notDeleted },
      select: deliveredOrderSelect,
    });
  }

  private ownedBy(client: Transaction | PrismaClient, orderId: string, sellerId: string) {
    return client.order.findFirst({
      where: { id: orderId, sellerId, status: { not: 'AWAITING_PAYMENT' }, ...notDeleted },
      select: labelOrderSelect,
    });
  }
}
