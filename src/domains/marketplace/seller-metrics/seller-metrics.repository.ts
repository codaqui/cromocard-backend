import { Prisma, type PrismaClient } from '@/generated/prisma/client';
import { OrderStatus } from '@/generated/prisma/enums';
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

export interface SellerMetricsRepository {
  salesByCardAndCondition(sellerId: string, range: DateRange): Promise<CardConditionSales[]>;
  findCards(ids: string[]): Promise<RankedCard[]>;
  findConditions(ids: string[]): Promise<RankedCondition[]>;
  hasSales(sellerId: string): Promise<boolean>;
}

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

export class PrismaSellerMetricsRepository implements SellerMetricsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async salesByCardAndCondition(sellerId: string, { from, to }: DateRange) {
    const statuses = Prisma.join(SOLD_ORDER_STATUSES.map((status) => Prisma.sql`${status}`));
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

  async hasSales(sellerId: string): Promise<boolean> {
    const sale = await this.prisma.order.findFirst({
      where: { sellerId, status: { in: SOLD_ORDER_STATUSES }, ...notDeleted },
      select: { id: true },
    });
    return sale !== null;
  }
}
