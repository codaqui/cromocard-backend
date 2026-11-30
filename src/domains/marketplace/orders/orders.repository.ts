import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import { PaymentMethod } from '@/generated/prisma/enums';
import type { Transaction } from '@/lib/transaction';

export const orderResultSelect = {
  id: true,
  code: true,
  status: true,
  totalAmount: true,
  cancelReason: true,
  listingId: true,
  listing: { select: { card: { select: { name: true } } } },
} satisfies Prisma.OrderSelect;

export type OrderRecord = Prisma.OrderGetPayload<{ select: typeof orderResultSelect }>;

export type NewOrder = Pick<
  Prisma.OrderUncheckedCreateInput,
  | 'listingId'
  | 'buyerId'
  | 'sellerId'
  | 'shippingAddressId'
  | 'itemsAmount'
  | 'shippingAmount'
  | 'totalAmount'
  | 'shippingMethod'
  | 'shippingService'
>;

export interface OrdersRepository {
  create(tx: Transaction, order: NewOrder): Promise<OrderRecord>;
  createPayment(tx: Transaction, orderId: string, value: Prisma.Decimal): Promise<string>;
  setGatewayReference(tx: Transaction, paymentId: string, sessionId: string): Promise<void>;
  findForBuyer(id: string, buyerId: string): Promise<OrderRecord | null>;
}

export class PrismaOrdersRepository implements OrdersRepository {
  constructor(private readonly prisma: PrismaClient) {}

  create(tx: Transaction, order: NewOrder): Promise<OrderRecord> {
    return tx.order.create({ data: order, select: orderResultSelect });
  }

  async createPayment(tx: Transaction, orderId: string, value: Prisma.Decimal): Promise<string> {
    const payment = await tx.payment.create({
      data: { orderId, value, method: PaymentMethod.CREDIT_CARD },
      select: { id: true },
    });
    return payment.id;
  }

  async setGatewayReference(tx: Transaction, paymentId: string, sessionId: string): Promise<void> {
    await tx.payment.update({ where: { id: paymentId }, data: { gatewayReference: sessionId } });
  }

  findForBuyer(id: string, buyerId: string): Promise<OrderRecord | null> {
    return this.prisma.order.findFirst({ where: { id, buyerId }, select: orderResultSelect });
  }
}
