import { OrderStatus } from '@/generated/prisma/enums';
import type { Transaction, TransactionRunner } from '@/lib/transaction';
import type { PaymentProvider } from '@/providers/payment/payment.provider';

import type { OrderResult } from './order.view';
import type { OrderPaymentsRepository } from './order-payments.repository';
import type { PaymentLogger } from './order-payments.service';
import type { OrdersService } from './orders.service';

export interface CancelCheckoutDeps {
  orders: Pick<OrdersService, 'findForBuyer'>;
  sessions: Pick<OrderPaymentsRepository, 'findSessionId'>;
  payments: Pick<PaymentProvider, 'expireCheckoutSession'>;
  cancelUnpaid: (tx: Transaction, orderId: string) => Promise<void>;
  transaction: TransactionRunner;
  logger: Pick<PaymentLogger, 'warn'>;
}

export class CancelCheckoutService {
  constructor(private readonly deps: CancelCheckoutDeps) {}

  async cancel(orderId: string, buyerId: string): Promise<OrderResult> {
    const order = await this.deps.orders.findForBuyer(orderId, buyerId);
    if (order.status !== OrderStatus.AWAITING_PAYMENT) return order;
    if (!(await this.expireSession(orderId))) return order;
    await this.deps.transaction((tx) => this.deps.cancelUnpaid(tx, orderId));
    return this.deps.orders.findForBuyer(orderId, buyerId);
  }

  private async expireSession(orderId: string): Promise<boolean> {
    const sessionId = await this.deps.sessions.findSessionId(orderId);
    if (!sessionId) return true;
    return this.deps.payments.expireCheckoutSession(sessionId).then(
      () => true,
      (error: unknown) => {
        this.deps.logger.warn({ err: error, orderId }, 'A Stripe não expirou a sessão do pedido');
        return false;
      },
    );
  }
}
