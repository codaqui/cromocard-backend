import type { RecordAuditLogInput } from '@/domains/admin/audit-logs/audit-logs.validator';
import { InvalidOrderStatusError } from '@/domains/marketplace/orders/orders.errors';
import { RecordingLogger } from '@/domains/marketplace/orders/payment-release.doubles';
import type {
  ReleasedPayment,
  ReleaseOptions,
} from '@/domains/marketplace/orders/payment-release.service';
import { Prisma } from '@/generated/prisma/client';
import { OrderStatus, PaymentStatus, StripeAccountStatus } from '@/generated/prisma/enums';
import type { Transaction, TransactionOptions } from '@/lib/transaction';
import { InMemoryMailProvider } from '@/providers/mail/memory.mail-provider';
import { FakePaymentProvider } from '@/providers/payment/fake.payment-provider';
import { FakeShippingProvider } from '@/providers/shipping/fake.shipping-provider';

import { AdminOrderCancellationService } from './admin-order-cancellation.service';
import { AdminOrderReleaseService } from './admin-order-release.service';

import type {
  AdminOrderListRecord,
  AdminOrderRecord,
  AdminOrdersFilter,
  AdminOrdersPage,
  AdminOrdersRepository,
  AdminOrdersSummaryCents,
  CanceledOrder,
  SummaryWindow,
  TabCountRows,
} from './admin-orders.repository';
import { AdminOrdersService } from './admin-orders.service';
import { isProblemReported } from './admin-orders.status-detail';
import type { AdminOrderTab } from './admin-orders.validator';

export const NOW = new Date('2026-11-27T15:00:00Z');
export const RELEASE_DAYS = 7;
export const ORDER_ID = '0193a000-0000-7000-8000-000000000042';
export const LISTING_ID = '0193a000-0000-7000-8000-0000000000a1';
export const ADMIN_ID = '0193a000-0000-7000-8000-0000000000ad';

const HOUR_IN_MS = 60 * 60 * 1000;
export const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * HOUR_IN_MS);

export interface StoredAdminOrder extends AdminOrderRecord {
  deletedAt: Date | null;
}

const DELIVERED_ORDER: StoredAdminOrder = {
  id: ORDER_ID,
  code: 42,
  status: OrderStatus.DELIVERED,
  createdAt: hoursAgo(80),
  totalAmount: new Prisma.Decimal('1788.40'),
  itemsAmount: new Prisma.Decimal('1750.00'),
  shippingAmount: new Prisma.Decimal('38.40'),
  shippingMethod: 'Correios SEDEX',
  shippingLabelId: 'fake-etiqueta-42',
  trackingCode: 'AA123456789BR',
  trackingUrl: 'https://www.melhorrastreio.com.br/rastreio/AA123456789BR',
  listingId: LISTING_ID,
  paidAt: hoursAgo(76),
  shippedAt: hoursAgo(60),
  deliveredAt: hoursAgo(20),
  releasedAt: null,
  stripeTransferId: null,
  platformFee: null,
  cancelReason: null,
  problemDescription: null,
  problemReportedAt: null,
  releaseFailedAt: null,
  listing: {
    card: {
      name: 'Charizard VMAX Shiny',
      frontImageUrl: 'https://cdn/charizard.png',
      album: { title: 'Destinos Brilhantes', category: { name: 'Pokémon TCG' } },
      category: { name: 'Pokémon' },
    },
    condition: { name: 'Near Mint' },
  },
  buyer: {
    id: '0193a000-0000-7000-8000-0000000000b1',
    name: 'Carla Souza',
    username: 'carla_cards',
    email: 'carla@cromocard.dev',
  },
  seller: {
    id: '0193a000-0000-7000-8000-0000000000c1',
    name: 'Elisa Martins',
    username: 'elisa_tcg',
    email: 'elisa@cromocard.dev',
    stripeAccountStatus: StripeAccountStatus.READY,
  },
  payment: { status: PaymentStatus.APPROVED, chargeId: 'ch_fake_42', refundedAt: null },
  deletedAt: null,
};

export function adminOrder(overrides: Partial<StoredAdminOrder> = {}): StoredAdminOrder {
  return { ...DELIVERED_ORDER, ...overrides };
}

const EMPTY_TOTALS: AdminOrdersSummaryCents = {
  custody: { cents: 0, orders: 0 },
  toReleaseIn7Days: { cents: 0, orders: 0 },
  releasedThisMonth: { cents: 0, orders: 0 },
  pendingTransfers: 0,
};

const containsText = (value: string | null, text: string) =>
  (value ?? '').toLowerCase().includes(text.toLowerCase());

const personMatches = ({ name, username }: StoredAdminOrder['buyer'], text: string) =>
  containsText(username, text) || containsText(name, text);

function matchesFilter(order: StoredAdminOrder, { since, search }: AdminOrdersFilter): boolean {
  if (order.deletedAt || (since && order.createdAt < since)) return false;
  if (!search) return true;
  const { code, text } = search;
  return (
    order.code === code || personMatches(order.buyer, text) || personMatches(order.seller, text)
  );
}

function matchesTab(order: StoredAdminOrder, tab: AdminOrderTab): boolean {
  if (tab === 'PROBLEM_REPORTED') return isProblemReported(order);
  return tab === 'ALL' || order.status === tab;
}

const tx = {} as Transaction;

export class InMemoryAdminOrders implements AdminOrdersRepository {
  readonly windows: SummaryWindow[] = [];
  readonly timeouts: (number | undefined)[] = [];
  totals: AdminOrdersSummaryCents = EMPTY_TOTALS;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(readonly orders: StoredAdminOrder[] = []) {}

  transaction = <T>(work: (client: Transaction) => Promise<T>, options?: TransactionOptions) => {
    this.timeouts.push(options?.timeout);
    const run = this.queue.then(() => this.atomically(work));
    this.queue = run.catch(() => undefined);
    return run;
  };

  summary(window: SummaryWindow): Promise<AdminOrdersSummaryCents> {
    this.windows.push(window);
    return Promise.resolve(this.totals);
  }

  list({ tab, skip, take, ...filter }: AdminOrdersPage): Promise<AdminOrderListRecord[]> {
    const rows = this.visible(filter)
      .filter((order) => matchesTab(order, tab))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return Promise.resolve(rows.slice(skip, skip + take));
  }

  countByTab(filter: AdminOrdersFilter): Promise<TabCountRows> {
    const rows = this.visible(filter);
    const statuses = Object.values(OrderStatus).map((status) => ({
      status,
      count: rows.filter((order) => order.status === status).length,
    }));
    return Promise.resolve({ statuses, problemReported: rows.filter(isProblemReported).length });
  }

  findDetail(id: string): Promise<AdminOrderRecord | null> {
    return Promise.resolve(this.live(id));
  }

  findStatus(id: string): Promise<OrderStatus | null> {
    return Promise.resolve(this.live(id)?.status ?? null);
  }

  lockForCancel(_tx: Transaction, id: string): Promise<AdminOrderRecord | null> {
    const order = this.live(id);
    return Promise.resolve(order && { ...order });
  }

  markCanceled(_tx: Transaction, { orderId, reason, refundedAt }: CanceledOrder): Promise<void> {
    const order = this.find(orderId);
    Object.assign(order, {
      status: OrderStatus.CANCELED,
      cancelReason: reason,
      payment: { ...order.payment, status: PaymentStatus.REFUNDED, refundedAt },
    });
    return Promise.resolve();
  }

  find(id: string): StoredAdminOrder {
    const order = this.orders.find((candidate) => candidate.id === id);
    if (!order) throw new Error(`Pedido ${id} não existe no double`);
    return order;
  }

  private live(id: string): StoredAdminOrder | null {
    return this.orders.find((order) => order.id === id && !order.deletedAt) ?? null;
  }

  private visible(filter: AdminOrdersFilter): StoredAdminOrder[] {
    return this.orders.filter((order) => matchesFilter(order, filter));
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

export class RecordingListings {
  readonly released: string[] = [];

  release(_tx: Transaction, listingId: string): Promise<void> {
    this.released.push(listingId);
    return Promise.resolve();
  }
}

export class RecordingAudit {
  readonly entries: RecordAuditLogInput[] = [];

  record(input: RecordAuditLogInput): Promise<RecordAuditLogInput> {
    this.entries.push(input);
    return Promise.resolve(input);
  }
}

export const BUYER_ORDER_URL = (orderId: string) => `https://cromocard.dev/pedidos/${orderId}`;
export const SELLER_ORDERS_URL = 'https://cromocard.dev/vendedor/pedidos';

export function adminOrdersWith(orders: StoredAdminOrder[] = [adminOrder()]) {
  const repository = new InMemoryAdminOrders(orders);
  const details = new AdminOrdersService({
    repository,
    releaseDays: RELEASE_DAYS,
    now: () => NOW,
  });
  return { repository, details, audit: new RecordingAudit() };
}

type AdminOrdersBase = ReturnType<typeof adminOrdersWith>;

export function cancellationServiceWith(
  orders?: StoredAdminOrder[],
  base: AdminOrdersBase = adminOrdersWith(orders),
) {
  const { repository, details, audit } = base;
  const deps = {
    payments: new FakePaymentProvider(),
    shipping: new FakeShippingProvider(),
    listings: new RecordingListings(),
    mail: new InMemoryMailProvider(),
    logger: new RecordingLogger(),
  };
  const service = new AdminOrderCancellationService({
    ...deps,
    repository,
    audit,
    details,
    transaction: repository.transaction,
    links: { buyerOrderUrl: BUYER_ORDER_URL, sellerOrdersUrl: SELLER_ORDERS_URL },
    now: () => NOW,
  });
  return { service, repository, audit, ...deps };
}

export class FakeReleases {
  readonly released: ReleasedPayment[] = [];
  failure: Error | null = null;

  constructor(private readonly repository: InMemoryAdminOrders) {}

  release(orderId: string, { onReleased }: Required<ReleaseOptions>): Promise<void> {
    return this.repository.transaction(async (tx) => {
      const order = this.repository.find(orderId);
      if (order.status !== OrderStatus.DELIVERED) throw new InvalidOrderStatusError();
      if (this.failure) throw this.failure;
      const released = {
        orderId,
        transferId: `tr_fake_${order.code}`,
        platformFee: '87.50',
        netAmount: '1662.50',
      };
      Object.assign(order, {
        status: OrderStatus.COMPLETED,
        stripeTransferId: released.transferId,
        platformFee: new Prisma.Decimal(released.platformFee),
        releasedAt: NOW,
      });
      await onReleased(tx, released);
      this.released.push(released);
    });
  }
}

export function releaseServiceWith(
  orders?: StoredAdminOrder[],
  base: AdminOrdersBase = adminOrdersWith(orders),
) {
  const { repository, details, audit } = base;
  const releases = new FakeReleases(repository);
  const service = new AdminOrderReleaseService({ statuses: repository, releases, audit, details });
  return { service, repository, releases, audit, details };
}
