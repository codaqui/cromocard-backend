import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import { OrderStatus } from '@/generated/prisma/enums';
import type { Transaction } from '@/lib/transaction';
import { notDeleted } from '@/shared/utils/soft-delete';
import { daysBefore } from '@/shared/utils/time-zone';

export const releaseOrderSelect = {
  id: true,
  code: true,
  status: true,
  itemsAmount: true,
  deliveredAt: true,
  stripeTransferId: true,
  problemReportedAt: true,
  releaseFailedAt: true,
  listing: { select: { card: { select: { name: true } } } },
  seller: {
    select: { name: true, email: true, stripeAccountId: true, stripeAccountStatus: true },
  },
  payment: { select: { chargeId: true } },
} satisfies Prisma.OrderSelect;

export type ReleaseOrderRecord = Prisma.OrderGetPayload<{ select: typeof releaseOrderSelect }>;

export interface ReleasedOrder {
  orderId: string;
  transferId: string;
  platformFee: string;
  releasedAt: Date;
}

export interface PaymentReleaseRepository {
  lockForRelease(tx: Transaction, orderId: string): Promise<ReleaseOrderRecord | null>;
  markReleased(tx: Transaction, released: ReleasedOrder): Promise<void>;
  markReleaseFailed(tx: Transaction, orderId: string, failedAt: Date): Promise<void>;
  findDueIds(now: Date, days: number): Promise<string[]>;
}

export class PrismaPaymentReleaseRepository implements PaymentReleaseRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async lockForRelease(tx: Transaction, orderId: string): Promise<ReleaseOrderRecord | null> {
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
    return tx.order.findFirst({
      where: { id: orderId, ...notDeleted },
      select: releaseOrderSelect,
    });
  }

  async markReleased(
    tx: Transaction,
    { orderId, transferId, platformFee, releasedAt }: ReleasedOrder,
  ): Promise<void> {
    await tx.order.update({
      where: { id: orderId },
      data: {
        status: OrderStatus.COMPLETED,
        stripeTransferId: transferId,
        platformFee,
        releasedAt,
        releaseFailedAt: null,
      },
    });
  }

  async markReleaseFailed(tx: Transaction, orderId: string, failedAt: Date): Promise<void> {
    await tx.order.update({ where: { id: orderId }, data: { releaseFailedAt: failedAt } });
  }

  async findDueIds(now: Date, days: number): Promise<string[]> {
    const orders = await this.prisma.order.findMany({
      where: {
        status: OrderStatus.DELIVERED,
        stripeTransferId: null,
        problemReportedAt: null,
        ...notDeleted,
        OR: [{ deliveredAt: { lte: daysBefore(now, days) } }, { releaseFailedAt: { not: null } }],
      },
      orderBy: [{ deliveredAt: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    return orders.map(({ id }) => id);
  }
}
