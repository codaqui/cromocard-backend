import type { RecordAuditLogInput } from '@/domains/admin/audit-logs/audit-logs.validator';
import type { ListingPurchaseService } from '@/domains/marketplace/listings/listing-purchase.service';
import { formatOrderCode } from '@/domains/marketplace/orders/order-code';
import {
  InvalidOrderStatusError,
  OrderNotFoundError,
  PaymentChargeMissingError,
} from '@/domains/marketplace/orders/orders.errors';
import { toCents } from '@/domains/marketplace/shared/platform-fee';
import { OrderStatus } from '@/generated/prisma/enums';
import { afterCommit, type Transaction, type TransactionRunner } from '@/lib/transaction';
import type { MailMessage, MailProvider } from '@/providers/mail/mail.provider';
import {
  orderCanceledBuyerMail,
  orderCanceledSellerMail,
} from '@/providers/mail/templates/order-canceled.mail';
import { STRIPE_TIMEOUT_MS } from '@/providers/payment/payment.factory';
import type { PaymentProvider } from '@/providers/payment/payment.provider';
import { MELHOR_ENVIO_TIMEOUT_MS } from '@/providers/shipping/melhor-envio.client';
import type {
  LabelCancellation,
  ShippingLabelProvider,
} from '@/providers/shipping/shipping.provider';

import type { AdminOrderDetail } from './admin-order.view';
import { OrderAlreadyClosedError } from './admin-orders.errors';
import type { AdminOrderCancellations, AdminOrderRecord } from './admin-orders.repository';
import { isCancellable, isClosed } from './admin-orders.status-detail';

export const CANCEL_TRANSACTION_TIMEOUT_MS = 3 * STRIPE_TIMEOUT_MS + 3 * MELHOR_ENVIO_TIMEOUT_MS;
export const CANCEL_STATUS_MESSAGE =
  'Só pedidos pagos, enviados ou entregues podem ser cancelados.';

export interface AuditRecorder {
  record(input: RecordAuditLogInput, tx?: Transaction): Promise<unknown>;
}

export interface OrderDetails {
  findDetail(id: string): Promise<AdminOrderDetail>;
}

export interface CancellationLogger {
  error(details: object, message: string): void;
}

export interface CancellationLinks {
  buyerOrderUrl: (orderId: string) => string;
  sellerOrdersUrl: string;
}

export interface AdminOrderCancellationDeps {
  repository: AdminOrderCancellations;
  payments: Pick<PaymentProvider, 'refund'>;
  shipping: Pick<ShippingLabelProvider, 'cancelLabel'>;
  listings: Pick<ListingPurchaseService, 'release'>;
  audit: AuditRecorder;
  mail: MailProvider;
  transaction: TransactionRunner;
  details: OrderDetails;
  links: CancellationLinks;
  logger: CancellationLogger;
  now: () => Date;
}

export interface CancelRequest {
  orderId: string;
  adminId: string;
  reason: string;
}

interface Refund {
  refundId: string;
  amount: string;
}

interface Cancellation extends Refund {
  labelCanceled: boolean;
  restocked: boolean;
}

function cancellableOrder(order: AdminOrderRecord | null): AdminOrderRecord {
  if (!order) throw new OrderNotFoundError();
  if (isClosed(order.status)) throw new OrderAlreadyClosedError();
  if (!isCancellable(order.status)) throw new InvalidOrderStatusError(CANCEL_STATUS_MESSAGE);
  return order;
}

function chargeIdOf({ payment }: AdminOrderRecord): string {
  if (!payment?.chargeId) throw new PaymentChargeMissingError();
  return payment.chargeId;
}

const restocks = (status: OrderStatus, label: LabelCancellation | null) =>
  status === OrderStatus.PAID || label === 'CANCELED';

export class AdminOrderCancellationService {
  constructor(private readonly deps: AdminOrderCancellationDeps) {}

  async cancel(request: CancelRequest): Promise<AdminOrderDetail> {
    await this.deps.transaction((tx) => this.cancelLocked(tx, request), {
      timeout: CANCEL_TRANSACTION_TIMEOUT_MS,
    });
    return this.deps.details.findDetail(request.orderId);
  }

  private async cancelLocked(tx: Transaction, request: CancelRequest): Promise<void> {
    const order = cancellableOrder(await this.deps.repository.lockForCancel(tx, request.orderId));
    const chargeId = chargeIdOf(order);
    const label = await this.cancelLabelOf(order);
    const restocked = restocks(order.status, label);
    const refund = await this.refund(order, chargeId);
    await this.deps.repository.markCanceled(tx, {
      orderId: order.id,
      reason: request.reason,
      refundedAt: this.deps.now(),
    });
    if (restocked) await this.deps.listings.release(tx, order.listingId);
    await this.recordAudit(tx, request, {
      ...refund,
      labelCanceled: label === 'CANCELED',
      restocked,
    });
    afterCommit(tx, () => void this.notify(order, request.reason));
  }

  private async refund(order: AdminOrderRecord, chargeId: string): Promise<Refund> {
    const amount = order.totalAmount.toFixed(2);
    const amountInCents = Number(toCents(amount));
    const { refundId } = await this.deps.payments.refund({
      orderId: order.id,
      chargeId,
      amountInCents,
    });
    return { refundId, amount };
  }

  private cancelLabelOf({ status, shippingLabelId }: AdminOrderRecord) {
    if (status !== OrderStatus.SHIPPED || !shippingLabelId) return Promise.resolve(null);
    return this.deps.shipping.cancelLabel(shippingLabelId);
  }

  private async recordAudit(tx: Transaction, request: CancelRequest, details: Cancellation) {
    await this.deps.audit.record(
      {
        adminId: request.adminId,
        action: 'ORDER_REFUNDED',
        entityType: 'ORDER',
        entityId: request.orderId,
        reason: request.reason,
        details: { ...details },
      },
      tx,
    );
  }

  private async notify(order: AdminOrderRecord, reason: string): Promise<void> {
    const messages = this.messagesOf(order, reason).map((message) =>
      this.deps.mail.send(message).catch((error: unknown) => {
        this.deps.logger.error({ err: error, orderId: order.id }, 'Falha ao avisar o cancelamento');
      }),
    );
    await Promise.all(messages);
  }

  private messagesOf(order: AdminOrderRecord, reason: string): MailMessage[] {
    const common = {
      cardName: order.listing.card.name,
      orderCode: formatOrderCode(order.code),
      reason,
    };
    const { buyer, seller } = order;
    return [
      orderCanceledBuyerMail({
        ...common,
        to: buyer.email,
        name: buyer.name,
        refundedAmount: order.totalAmount.toFixed(2),
        link: this.deps.links.buyerOrderUrl(order.id),
      }),
      orderCanceledSellerMail({
        ...common,
        to: seller.email,
        name: seller.name,
        link: this.deps.links.sellerOrdersUrl,
      }),
    ];
  }
}
