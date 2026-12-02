import { Prisma } from '@/generated/prisma/client';
import { OrderStatus, StripeAccountStatus } from '@/generated/prisma/enums';
import type { Transaction, TransactionOptions } from '@/lib/transaction';
import { InMemoryMailProvider } from '@/providers/mail/memory.mail-provider';
import { FakePaymentProvider } from '@/providers/payment/fake.payment-provider';

import { isReleaseDue } from './order-release';
import type {
  PaymentReleaseRepository,
  ReleasedOrder,
  ReleaseOrderRecord,
} from './payment-release.repository';
import { PaymentReleaseService, type ReleaseLogger } from './payment-release.service';

export const NOW = new Date('2026-11-27T15:00:00Z');
export const RELEASE_DAYS = 7;
export const SELLER_ORDERS_URL = 'https://cromocard.dev/vendedor/pedidos';

export interface StoredReleaseOrder extends ReleaseOrderRecord {
  platformFee: string | null;
  releasedAt: Date | null;
}

const DELIVERED_MESSI: StoredReleaseOrder = {
  id: 'messi',
  code: 1,
  status: OrderStatus.DELIVERED,
  itemsAmount: new Prisma.Decimal('1750.00'),
  deliveredAt: new Date('2026-11-20T13:05:00Z'),
  stripeTransferId: null,
  problemReportedAt: null,
  releaseFailedAt: null,
  platformFee: null,
  releasedAt: null,
  listing: { card: { name: 'Lionel Messi' } },
  seller: {
    name: 'Tiago',
    email: 'tiago@cromocard.dev',
    stripeAccountId: 'acct_fake_tiago',
    stripeAccountStatus: StripeAccountStatus.READY,
  },
  payment: { chargeId: 'ch_fake_messi' },
};

export function releasableOrder(overrides: Partial<StoredReleaseOrder> = {}): StoredReleaseOrder {
  return { ...DELIVERED_MESSI, ...overrides };
}

const tx = {} as Transaction;

export class InMemoryPaymentReleases implements PaymentReleaseRepository {
  readonly timeouts: (number | undefined)[] = [];
  private queue: Promise<unknown> = Promise.resolve();

  constructor(readonly orders: StoredReleaseOrder[] = []) {}

  transaction = <T>(work: (client: Transaction) => Promise<T>, options?: TransactionOptions) => {
    this.timeouts.push(options?.timeout);
    const run = this.queue.then(() => this.atomically(work));
    this.queue = run.catch(() => undefined);
    return run;
  };

  lockForRelease(_tx: Transaction, orderId: string): Promise<ReleaseOrderRecord | null> {
    return Promise.resolve(this.find(orderId) ?? null);
  }

  markReleased(_tx: Transaction, { orderId, transferId, ...released }: ReleasedOrder) {
    return this.update(orderId, {
      ...released,
      status: OrderStatus.COMPLETED,
      stripeTransferId: transferId,
      releaseFailedAt: null,
    });
  }

  markReleaseFailed(_tx: Transaction, orderId: string, failedAt: Date): Promise<void> {
    return this.update(orderId, { releaseFailedAt: failedAt });
  }

  findDueIds(now: Date, days: number): Promise<string[]> {
    const due = this.orders.filter((order) => isReleaseDue(order, now, days));
    return Promise.resolve(due.map(({ id }) => id));
  }

  find(orderId: string): StoredReleaseOrder | undefined {
    return this.orders.find(({ id }) => id === orderId);
  }

  private update(orderId: string, changes: Partial<StoredReleaseOrder>): Promise<void> {
    this.orders
      .filter(({ id }) => id === orderId)
      .forEach((order) => Object.assign(order, changes));
    return Promise.resolve();
  }

  private async atomically<T>(work: (client: Transaction) => Promise<T>): Promise<T> {
    const snapshot = this.orders.map((order) => ({ ...order }));
    try {
      return await work(tx);
    } catch (error) {
      this.orders.splice(0, this.orders.length, ...snapshot);
      throw error;
    }
  }
}

export interface LogEntry {
  level: 'info' | 'error';
  details: object;
  message: string;
}

export class RecordingLogger implements ReleaseLogger {
  readonly entries: LogEntry[] = [];

  info(details: object, message: string): void {
    this.entries.push({ level: 'info', details, message });
  }

  error(details: object, message: string): void {
    this.entries.push({ level: 'error', details, message });
  }
}

export function paymentReleaseServiceWith(orders: StoredReleaseOrder[] = [releasableOrder()]) {
  const repository = new InMemoryPaymentReleases(orders);
  const payments = new FakePaymentProvider();
  const mail = new InMemoryMailProvider();
  const logger = new RecordingLogger();
  const service = new PaymentReleaseService({
    repository,
    payments,
    transaction: repository.transaction,
    mail,
    sellerOrdersUrl: SELLER_ORDERS_URL,
    releaseDays: RELEASE_DAYS,
    logger,
    now: () => NOW,
  });
  return { service, repository, payments, mail, logger };
}
