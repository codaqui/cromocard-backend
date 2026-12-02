import { PROBLEM_REPORTABLE_STATUSES } from '@/domains/marketplace/orders/order-release';
import { PLATFORM_FEE_PERCENT } from '@/domains/marketplace/shared/platform-fee';
import { Prisma, type PrismaClient } from '@/generated/prisma/client';
import { OrderStatus, PaymentStatus } from '@/generated/prisma/enums';
import type { Transaction } from '@/lib/transaction';
import { notDeleted } from '@/shared/utils/soft-delete';

import type { OrderSearch } from './admin-orders.search';
import type { AdminOrderTab } from './admin-orders.validator';

const personSelect = { select: { id: true, name: true, username: true } } as const;

export const adminOrderListSelect = {
  id: true,
  code: true,
  status: true,
  createdAt: true,
  totalAmount: true,
  shippingMethod: true,
  shippingLabelId: true,
  paidAt: true,
  deliveredAt: true,
  releasedAt: true,
  stripeTransferId: true,
  problemReportedAt: true,
  releaseFailedAt: true,
  listing: { select: { card: { select: { name: true, frontImageUrl: true } } } },
  buyer: personSelect,
  seller: personSelect,
  payment: { select: { status: true } },
} satisfies Prisma.OrderSelect;

export const adminOrderDetailSelect = {
  ...adminOrderListSelect,
  listingId: true,
  itemsAmount: true,
  shippingAmount: true,
  trackingCode: true,
  trackingUrl: true,
  shippedAt: true,
  platformFee: true,
  cancelReason: true,
  problemDescription: true,
  listing: {
    select: {
      card: {
        select: {
          name: true,
          frontImageUrl: true,
          album: { select: { title: true, category: { select: { name: true } } } },
          category: { select: { name: true } },
        },
      },
      condition: { select: { name: true } },
    },
  },
  buyer: { select: { id: true, name: true, username: true, email: true } },
  seller: {
    select: { id: true, name: true, username: true, email: true, stripeAccountStatus: true },
  },
  payment: { select: { status: true, chargeId: true, refundedAt: true } },
} satisfies Prisma.OrderSelect;

export type AdminOrderListRecord = Prisma.OrderGetPayload<{ select: typeof adminOrderListSelect }>;
export type AdminOrderRecord = Prisma.OrderGetPayload<{ select: typeof adminOrderDetailSelect }>;

export interface AdminOrdersFilter {
  since?: Date;
  search?: OrderSearch;
}

export interface AdminOrdersPage extends AdminOrdersFilter {
  tab: AdminOrderTab;
  skip: number;
  take: number;
}

export interface StatusCount {
  status: OrderStatus;
  count: number;
}

export interface TabCountRows {
  statuses: StatusCount[];
  problemReported: number;
}

export interface SummaryWindow {
  deliveredBy: Date;
  monthStart: Date;
}

export interface OrderTotalsCents {
  cents: number;
  orders: number;
}

export interface AdminOrdersSummaryCents {
  custody: OrderTotalsCents;
  toReleaseIn7Days: OrderTotalsCents;
  releasedThisMonth: OrderTotalsCents;
  pendingTransfers: number;
}

export interface CanceledOrder {
  orderId: string;
  reason: string;
  refundedAt: Date;
}

export interface AdminOrdersReader {
  summary(window: SummaryWindow): Promise<AdminOrdersSummaryCents>;
  list(page: AdminOrdersPage): Promise<AdminOrderListRecord[]>;
  countByTab(filter: AdminOrdersFilter): Promise<TabCountRows>;
  findDetail(id: string): Promise<AdminOrderRecord | null>;
}

export interface AdminOrderStatuses {
  findStatus(id: string): Promise<OrderStatus | null>;
}

export interface AdminOrderCancellations {
  lockForCancel(tx: Transaction, id: string): Promise<AdminOrderRecord | null>;
  markCanceled(tx: Transaction, canceled: CanceledOrder): Promise<void>;
}

export type AdminOrdersRepository = AdminOrdersReader &
  AdminOrderStatuses &
  AdminOrderCancellations;

type SummaryRow = {
  custodyCents: bigint;
  custodyOrders: number;
  toReleaseCents: bigint;
  toReleaseOrders: number;
  releasedCents: bigint;
  releasedOrders: number;
  pendingOrders: number;
};

const classifiedOrdersOf = ({ deliveredBy, monthStart }: SummaryWindow) => Prisma.sql`
  WITH classified AS (
    SELECT p.value AS paid_value,
      (o.items_amount * 100)::bigint AS items_cents,
      (o.platform_fee * 100)::bigint AS fee_cents,
      (p.status = 'APPROVED' AND o.status IN ('PAID', 'SHIPPED', 'DELIVERED')
        AND o.stripe_transfer_id IS NULL) AS in_custody,
      (o.status = 'DELIVERED' AND o.stripe_transfer_id IS NULL
        AND o.problem_reported_at IS NULL) AS awaiting_release,
      (o.delivered_at <= ${deliveredBy}) AS releases_in_window,
      (o.status = 'COMPLETED' AND o.released_at >= ${monthStart}) AS released_this_month,
      (o.release_failed_at IS NOT NULL) AS release_failed
    FROM orders o
    LEFT JOIN payments p ON p.order_id = o.id AND p.deleted_at IS NULL
    WHERE o.deleted_at IS NULL
  )`;

const feeCentsOf = Prisma.sql`items_cents * ${PLATFORM_FEE_PERCENT}::bigint / 100`;

const summaryOf = (window: SummaryWindow) => Prisma.sql`${classifiedOrdersOf(window)}
  SELECT
    (COALESCE(SUM(paid_value) FILTER (WHERE in_custody), 0) * 100)::bigint AS "custodyCents",
    (COUNT(*) FILTER (WHERE in_custody))::int AS "custodyOrders",
    COALESCE(SUM(items_cents - ${feeCentsOf})
      FILTER (WHERE awaiting_release AND releases_in_window), 0)::bigint AS "toReleaseCents",
    (COUNT(*) FILTER (WHERE awaiting_release AND releases_in_window))::int AS "toReleaseOrders",
    COALESCE(SUM(items_cents - COALESCE(fee_cents, ${feeCentsOf}))
      FILTER (WHERE released_this_month), 0)::bigint AS "releasedCents",
    (COUNT(*) FILTER (WHERE released_this_month))::int AS "releasedOrders",
    (COUNT(*) FILTER (WHERE awaiting_release AND release_failed))::int AS "pendingOrders"
  FROM classified`;

const toSummary = (row: SummaryRow): AdminOrdersSummaryCents => ({
  custody: { cents: Number(row.custodyCents), orders: row.custodyOrders },
  toReleaseIn7Days: { cents: Number(row.toReleaseCents), orders: row.toReleaseOrders },
  releasedThisMonth: { cents: Number(row.releasedCents), orders: row.releasedOrders },
  pendingTransfers: row.pendingOrders,
});

const containsText = (text: string) => ({ contains: text, mode: 'insensitive' as const });

const personMatching = (text: string): Prisma.UserWhereInput => ({
  OR: [{ username: containsText(text) }, { name: containsText(text) }],
});

function searchWhere(search?: OrderSearch): Prisma.OrderWhereInput {
  if (!search) return {};
  const byCode = search.code === undefined ? [] : [{ code: search.code }];
  return {
    OR: [
      ...byCode,
      { buyer: personMatching(search.text) },
      { seller: personMatching(search.text) },
    ],
  };
}

const filterWhere = ({ since, search }: AdminOrdersFilter): Prisma.OrderWhereInput => ({
  ...notDeleted,
  createdAt: { gte: since },
  ...searchWhere(search),
});

const problemReportedWhere: Prisma.OrderWhereInput = {
  problemReportedAt: { not: null },
  status: { in: PROBLEM_REPORTABLE_STATUSES },
};

function tabWhere(tab: AdminOrderTab): Prisma.OrderWhereInput {
  if (tab === 'ALL') return {};
  if (tab === 'PROBLEM_REPORTED') return problemReportedWhere;
  return { status: tab };
}

export class PrismaAdminOrdersRepository implements AdminOrdersRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async summary(window: SummaryWindow): Promise<AdminOrdersSummaryCents> {
    const [row] = await this.prisma.$queryRaw<[SummaryRow]>(summaryOf(window));
    return toSummary(row);
  }

  list({ tab, skip, take, ...filter }: AdminOrdersPage): Promise<AdminOrderListRecord[]> {
    return this.prisma.order.findMany({
      where: { ...filterWhere(filter), ...tabWhere(tab) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
      select: adminOrderListSelect,
    });
  }

  async countByTab(filter: AdminOrdersFilter): Promise<TabCountRows> {
    const where = filterWhere(filter);
    const [rows, problemReported] = await Promise.all([
      this.prisma.order.groupBy({ by: ['status'], where, _count: { _all: true } }),
      this.prisma.order.count({ where: { ...where, ...problemReportedWhere } }),
    ]);
    const statuses = rows.map(({ status, _count }) => ({ status, count: _count._all }));
    return { statuses, problemReported };
  }

  findDetail(id: string): Promise<AdminOrderRecord | null> {
    return this.detailOf(this.prisma, id);
  }

  async findStatus(id: string): Promise<OrderStatus | null> {
    const order = await this.prisma.order.findFirst({
      where: { id, ...notDeleted },
      select: { status: true },
    });
    return order?.status ?? null;
  }

  async lockForCancel(tx: Transaction, id: string): Promise<AdminOrderRecord | null> {
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${id}::uuid AND deleted_at IS NULL FOR UPDATE`;
    return this.detailOf(tx, id);
  }

  async markCanceled(
    tx: Transaction,
    { orderId, reason, refundedAt }: CanceledOrder,
  ): Promise<void> {
    await tx.order.update({
      where: { id: orderId },
      data: { status: OrderStatus.CANCELED, cancelReason: reason },
    });
    await tx.payment.updateMany({
      where: { orderId, ...notDeleted },
      data: { status: PaymentStatus.REFUNDED, refundedAt },
    });
  }

  private detailOf(client: Transaction | PrismaClient, id: string) {
    return client.order.findFirst({ where: { id, ...notDeleted }, select: adminOrderDetailSelect });
  }
}
