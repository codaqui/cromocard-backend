import {
  InvalidOrderStatusError,
  OrderNotFoundError,
} from '@/domains/marketplace/orders/orders.errors';
import type {
  PaymentReleaseService,
  ReleasedPayment,
} from '@/domains/marketplace/orders/payment-release.service';
import type { OrderStatus } from '@/generated/prisma/enums';
import type { Transaction } from '@/lib/transaction';
import type { AppError } from '@/shared/errors/app-error';

import type { AuditRecorder, OrderDetails } from './admin-order-cancellation.service';
import type { AdminOrderDetail } from './admin-order.view';
import { OrderAlreadyClosedError } from './admin-orders.errors';
import type { AdminOrderStatuses } from './admin-orders.repository';
import { isClosed, isReleasable } from './admin-orders.status-detail';

export const RELEASE_STATUS_MESSAGE = 'Só pedidos entregues podem ser liberados.';

export interface AdminOrderReleaseDeps {
  statuses: AdminOrderStatuses;
  releases: Pick<PaymentReleaseService, 'release'>;
  audit: AuditRecorder;
  details: OrderDetails;
}

export interface ReleaseRequest {
  orderId: string;
  adminId: string;
}

function releaseStatusError(status: OrderStatus | null): AppError | null {
  if (status === null) return new OrderNotFoundError();
  if (isClosed(status)) return new OrderAlreadyClosedError();
  if (!isReleasable(status)) return new InvalidOrderStatusError(RELEASE_STATUS_MESSAGE);
  return null;
}

export class AdminOrderReleaseService {
  constructor(private readonly deps: AdminOrderReleaseDeps) {}

  async release({ orderId, adminId }: ReleaseRequest): Promise<AdminOrderDetail> {
    const error = releaseStatusError(await this.deps.statuses.findStatus(orderId));
    if (error) throw error;
    await this.deps.releases
      .release(orderId, { onReleased: (tx, released) => this.recordAudit(tx, adminId, released) })
      .catch((failure: unknown) => this.rethrow(orderId, failure));
    return this.deps.details.findDetail(orderId);
  }

  private async recordAudit(tx: Transaction, adminId: string, released: ReleasedPayment) {
    const { orderId, transferId, platformFee, netAmount } = released;
    await this.deps.audit.record(
      {
        adminId,
        action: 'ORDER_PAYMENT_RELEASED',
        entityType: 'ORDER',
        entityId: orderId,
        details: { transferId, platformFee, netAmount },
      },
      tx,
    );
  }

  private async rethrow(orderId: string, failure: unknown): Promise<never> {
    if (!(failure instanceof InvalidOrderStatusError)) throw failure;
    throw releaseStatusError(await this.deps.statuses.findStatus(orderId)) ?? failure;
  }
}
