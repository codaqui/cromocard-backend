import { Prisma, type PrismaClient } from '@/generated/prisma/client';
import { OrderStatus } from '@/generated/prisma/enums';
import { toCents } from '@/domains/marketplace/shared/platform-fee';
import type { DateRange } from '@/shared/utils/time-zone';
import { notDeleted } from '@/shared/utils/soft-delete';

export const SOLD_ORDER_STATUSES: OrderStatus[] = [
  OrderStatus.PAID,
  OrderStatus.SHIPPED,
  OrderStatus.DELIVERED,
  OrderStatus.COMPLETED,
];

export interface CardConditionSales {
  cardId: string;
  conditionId: string | null;
  units: number;
  revenueCents: number;
}

const rankedCardSelect = {
  id: true,
  name: true,
  number: true,
  frontImageUrl: true,
  album: { select: { title: true } },
} satisfies Prisma.CardSelect;

export type RankedCard = Prisma.CardGetPayload<{ select: typeof rankedCardSelect }>;

export interface RankedCondition {
  id: string;
  name: string;
  sortOrder: number;
}

export interface DailySales {
  day: string;
  revenueCents: number;
  units: number;
  count: number;
}

export interface Payouts {
  releasedCents: bigint;
  pendingCents: bigint;
}

export interface SellerSalesRepository {
  dailySales(sellerId: string, range: DateRange): Promise<DailySales[]>;
  payouts(sellerId: string, range: DateRange): Promise<Payouts>;
  hasSales(sellerId: string): Promise<boolean>;
}

export interface SellerMetricsRepository {
  salesByCardAndCondition(sellerId: string, range: DateRange): Promise<CardConditionSales[]>;
  findCards(ids: string[]): Promise<RankedCard[]>;
  findConditions(ids: string[]): Promise<RankedCondition[]>;
  hasSales(sellerId: string): Promise<boolean>;
}

interface DailyRow {
  day: string;
  revenue_cents: bigint;
  units: bigint;
  count: bigint;
}

const PENDING_PAYOUT_STATUSES: OrderStatus[] = [
  OrderStatus.PAID,
  OrderStatus.SHIPPED,
  OrderStatus.DELIVERED,
];

const soldStatuses = () => Prisma.join(SOLD_ORDER_STATUSES.map((status) => Prisma.sql`${status}`));

const centsOf = (amount: Prisma.Decimal | null) => toCents(amount?.toFixed(2) ?? '0');

const toDailySales = (row: DailyRow): DailySales => ({
  day: row.day,
  revenueCents: Number(row.revenue_cents),
  units: Number(row.units),
  count: Number(row.count),
});

interface SalesRow {
  card_id: string;
  condition_id: string | null;
  units: bigint;
  revenue_cents: bigint;
}

const toSales = (row: SalesRow): CardConditionSales => ({
  cardId: row.card_id,
  conditionId: row.condition_id,
  units: Number(row.units),
  revenueCents: Number(row.revenue_cents),
});

export class PrismaSellerMetricsRepository
  implements SellerMetricsRepository, SellerSalesRepository
{
  constructor(private readonly prisma: PrismaClient) {}

  async salesByCardAndCondition(sellerId: string, { from, to }: DateRange) {
    const statuses = soldStatuses();
    const rows = await this.prisma.$queryRaw<SalesRow[]>`
      SELECT l.card_id, l.condition_id,
             SUM(o.quantity)::bigint AS units,
             SUM(ROUND(o.items_amount * 100))::bigint AS revenue_cents
        FROM orders o
        JOIN listings l ON l.id = o.listing_id
       WHERE o.seller_id = ${sellerId}::uuid
         AND o.deleted_at IS NULL
         AND o.status::text IN (${statuses})
         AND o.paid_at >= ${from} AND o.paid_at <= ${to}
       GROUP BY l.card_id, l.condition_id`;
    return rows.map(toSales);
  }

  findCards(ids: string[]): Promise<RankedCard[]> {
    return this.prisma.card.findMany({ where: { id: { in: ids } }, select: rankedCardSelect });
  }

  findConditions(ids: string[]): Promise<RankedCondition[]> {
    return this.prisma.cardCondition.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, sortOrder: true },
    });
  }

  async dailySales(sellerId: string, { from, to }: DateRange): Promise<DailySales[]> {
    const rows = await this.prisma.$queryRaw<DailyRow[]>`
      SELECT to_char(o.paid_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS day,
             SUM(ROUND(o.items_amount * 100))::bigint AS revenue_cents,
             SUM(o.quantity)::bigint AS units,
             COUNT(*)::bigint AS count
        FROM orders o
       WHERE o.seller_id = ${sellerId}::uuid
         AND o.deleted_at IS NULL
         AND o.status::text IN (${soldStatuses()})
         AND o.paid_at >= ${from} AND o.paid_at <= ${to}
       GROUP BY 1`;
    return rows.map(toDailySales);
  }

  async payouts(sellerId: string, { from, to }: DateRange): Promise<Payouts> {
    const base = { sellerId, ...notDeleted };
    const [released, pending] = await this.prisma.$transaction([
      this.prisma.order.aggregate({
        where: { ...base, status: OrderStatus.COMPLETED, releasedAt: { gte: from, lte: to } },
        _sum: { itemsAmount: true },
      }),
      this.prisma.order.aggregate({
        where: { ...base, status: { in: PENDING_PAYOUT_STATUSES }, releasedAt: null },
        _sum: { itemsAmount: true },
      }),
    ]);
    return {
      releasedCents: centsOf(released._sum.itemsAmount),
      pendingCents: centsOf(pending._sum.itemsAmount),
    };
  }

  async hasSales(sellerId: string): Promise<boolean> {
    const sale = await this.prisma.order.findFirst({
      where: { sellerId, status: { in: SOLD_ORDER_STATUSES }, ...notDeleted },
      select: { id: true },
    });
    return sale !== null;
  }
}
