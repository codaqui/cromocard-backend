import type { PrismaClient } from '@/generated/prisma/client';
import { OrderStatus, PaymentStatus } from '@/generated/prisma/enums';
import type { Transaction } from '@/lib/transaction';

export const UNPAID_CANCEL_REASON = 'pagamento não concluído';

export interface PaidChange {
  orderId: string;
  chargeId: string | null;
  paidAt: Date;
}

export interface SaleNotice {
  code: number;
  itemsAmount: number;
  paidAt: Date;
  cardName: string;
  seller: { email: string; name: string };
}

export interface OrderPaymentsRepository {
  findOrderIdBySession(sessionId: string): Promise<string | null>;
  findSessionId(orderId: string): Promise<string | null>;
  markPaid(tx: Transaction, change: PaidChange): Promise<boolean>;
  cancelUnpaid(tx: Transaction, orderId: string): Promise<string | null>;
  findSaleNotice(orderId: string): Promise<SaleNotice | null>;
}

const awaiting = (id: string) => ({ id, status: OrderStatus.AWAITING_PAYMENT });

export class PrismaOrderPaymentsRepository implements OrderPaymentsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findOrderIdBySession(sessionId: string): Promise<string | null> {
    const payment = await this.prisma.payment.findFirst({
      where: { gatewayReference: sessionId },
      select: { orderId: true },
    });
    return payment?.orderId ?? null;
  }

  async findSessionId(orderId: string): Promise<string | null> {
    const payment = await this.prisma.payment.findUnique({
      where: { orderId },
      select: { gatewayReference: true },
    });
    return payment?.gatewayReference ?? null;
  }

  async markPaid(tx: Transaction, { orderId, chargeId, paidAt }: PaidChange): Promise<boolean> {
    const { count } = await tx.order.updateMany({
      where: awaiting(orderId),
      data: { status: OrderStatus.PAID, paidAt },
    });
    if (count === 0) return false;
    await tx.payment.updateMany({
      where: { orderId },
      data: { status: PaymentStatus.APPROVED, chargeId, paidAt },
    });
    return true;
  }

  async cancelUnpaid(tx: Transaction, orderId: string): Promise<string | null> {
    const data = { status: OrderStatus.CANCELED, cancelReason: UNPAID_CANCEL_REASON };
    const { count } = await tx.order.updateMany({ where: awaiting(orderId), data });
    if (count === 0) return null;
    await tx.payment.updateMany({ where: { orderId }, data: { status: PaymentStatus.REJECTED } });
    const { listingId } = await tx.order.findUniqueOrThrow({
      where: { id: orderId },
      select: { listingId: true },
    });
    return listingId;
  }

  async findSaleNotice(orderId: string): Promise<SaleNotice | null> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: {
        code: true,
        itemsAmount: true,
        paidAt: true,
        listing: { select: { card: { select: { name: true } } } },
        seller: { select: { email: true, name: true } },
      },
    });
    if (!order?.paidAt) return null;
    const { listing, itemsAmount, paidAt, ...rest } = order;
    return { ...rest, paidAt, itemsAmount: itemsAmount.toNumber(), cardName: listing.card.name };
  }
}
