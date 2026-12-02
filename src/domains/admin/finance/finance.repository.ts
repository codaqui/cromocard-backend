import { Prisma, type PrismaClient } from '@/generated/prisma/client';
import { type PaginationQuery, toSkipTake } from '@/shared/utils/pagination';
import { BRASILIA_TIME_ZONE, type DateRange } from '@/shared/utils/time-zone';

export type MovementType = 'PAYMENT' | 'RELEASE';

export interface OrderTotals {
  cents: number;
  orders: number;
}

export interface LedgerEntry {
  at: Date;
  type: MovementType;
  orderId: string;
  buyer: string;
  seller: string;
  amountCents: number;
}

export interface LedgerPage {
  entries: LedgerEntry[];
  total: number;
  receivedCents: number;
  releasedCents: number;
}

export interface SellerStats {
  id: string;
  listedVolumeCents: number;
  activeListings: number;
}

export interface CardStats {
  id: string;
  averagePriceCents: number | null;
  prices: number;
}

export interface GroupStats {
  id: string;
  negotiatedVolumeCents: number;
  activeNegotiations: number;
}

export interface DailyVolume {
  day: string;
  receivedCents: number;
  releasedCents: number;
  releasedOrders: number;
}

export interface DailyVolumePage {
  rows: DailyVolume[];
  total: number;
}

export interface FinanceRepository {
  custodyCents(): Promise<number>;
  deliveredTotals(range: DateRange): Promise<OrderTotals>;
  releasedTotals(range: DateRange): Promise<OrderTotals>;
  ledger(day: DateRange, pagination: PaginationQuery): Promise<LedgerPage>;
  sellerStats(ids: string[]): Promise<SellerStats[]>;
  cardStats(ids: string[], since: Date): Promise<CardStats[]>;
  groupStats(ids: string[]): Promise<GroupStats[]>;
  dailyVolume(range: DateRange, limit?: number): Promise<DailyVolumePage>;
}

const approvedPaymentOf = Prisma.sql`
  FROM payments p
  JOIN orders o ON o.id = p.order_id
  WHERE p.status = 'APPROVED' AND p.deleted_at IS NULL AND o.deleted_at IS NULL`;

const movementsOf = ({ from, to }: DateRange) => Prisma.sql`
  WITH movements AS (
    SELECT p.updated_at AS at, 'PAYMENT' AS type, o.id AS order_id, o.buyer_id, o.seller_id, p.value
    ${approvedPaymentOf} AND p.updated_at >= ${from} AND p.updated_at < ${to}
    UNION ALL
    SELECT o.released_at, 'RELEASE', o.id, o.buyer_id, o.seller_id, p.value
    ${approvedPaymentOf} AND o.status = 'COMPLETED' AND o.released_at >= ${from} AND o.released_at < ${to}
  )`;

const dailyVolumeOf = (range: DateRange, limit?: number) => Prisma.sql`${movementsOf(range)}
  SELECT to_char(at AT TIME ZONE ${BRASILIA_TIME_ZONE}, 'YYYY-MM-DD') AS day,
    (COALESCE(SUM(value) FILTER (WHERE type = 'PAYMENT'), 0) * 100)::bigint AS received,
    (COALESCE(SUM(value) FILTER (WHERE type = 'RELEASE'), 0) * 100)::bigint AS released,
    (COUNT(*) FILTER (WHERE type = 'RELEASE'))::int AS orders,
    (COUNT(*) OVER ())::int AS total
  FROM movements GROUP BY 1 ORDER BY 1 LIMIT ${limit ?? null}`;

type CentsRow = { cents: bigint };
type TotalsRow = CentsRow & { orders: number };
type LedgerRow = {
  at: Date;
  type: MovementType;
  orderId: string;
  buyer: string;
  seller: string;
  cents: bigint;
};
type LedgerTotalsRow = { total: number; received: bigint; released: bigint };
type SellerRow = {
  id: string;
  volume: bigint;
  active: number;
};
type CardRow = { id: string; average: bigint | null; prices: number };
type GroupRow = { id: string; volume: bigint; active: number };
type DailyVolumeRow = {
  day: string;
  received: bigint;
  released: bigint;
  orders: number;
  total: number;
};

const toDailyVolume = ({ day, received, released, orders }: DailyVolumeRow): DailyVolume => ({
  day,
  receivedCents: Number(received),
  releasedCents: Number(released),
  releasedOrders: orders,
});

const toLedgerEntry = ({ cents, ...entry }: LedgerRow): LedgerEntry => ({
  ...entry,
  amountCents: Number(cents),
});

export class PrismaFinanceRepository implements FinanceRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async custodyCents(): Promise<number> {
    const [{ cents }] = await this.prisma.$queryRaw<[CentsRow]>`
      SELECT (COALESCE(SUM(p.value), 0) * 100)::bigint AS cents
      ${approvedPaymentOf} AND o.status IN ('PAID', 'SHIPPED', 'DELIVERED') AND o.stripe_transfer_id IS NULL`;
    return Number(cents);
  }

  async deliveredTotals({ from, to }: DateRange): Promise<OrderTotals> {
    const [{ cents, orders }] = await this.prisma.$queryRaw<[TotalsRow]>`
      SELECT (COALESCE(SUM(p.value), 0) * 100)::bigint AS cents, COUNT(*)::int AS orders
      ${approvedPaymentOf} AND o.status = 'DELIVERED' AND o.updated_at >= ${from} AND o.updated_at <= ${to}`;
    return { cents: Number(cents), orders };
  }

  async releasedTotals({ from, to }: DateRange): Promise<OrderTotals> {
    const [{ cents, orders }] = await this.prisma.$queryRaw<[TotalsRow]>`
      SELECT (COALESCE(SUM(p.value), 0) * 100)::bigint AS cents, COUNT(*)::int AS orders
      ${approvedPaymentOf} AND o.status = 'COMPLETED' AND o.released_at >= ${from} AND o.released_at <= ${to}`;
    return { cents: Number(cents), orders };
  }

  async ledger(day: DateRange, pagination: PaginationQuery): Promise<LedgerPage> {
    const { skip, take } = toSkipTake(pagination);
    const [rows, [{ total, received, released }]] = await Promise.all([
      this.prisma.$queryRaw<LedgerRow[]>`${movementsOf(day)}
        SELECT m.at, m.type, m.order_id AS "orderId", COALESCE(b.username, b.name) AS buyer,
               s.name AS seller, (m.value * 100)::bigint AS cents
        FROM movements m JOIN users b ON b.id = m.buyer_id JOIN users s ON s.id = m.seller_id
        ORDER BY m.at DESC, m.order_id DESC, m.type LIMIT ${take} OFFSET ${skip}`,
      this.prisma.$queryRaw<[LedgerTotalsRow]>`${movementsOf(day)}
        SELECT COUNT(*)::int AS total,
          (COALESCE(SUM(value) FILTER (WHERE type = 'PAYMENT'), 0) * 100)::bigint AS received,
          (COALESCE(SUM(value) FILTER (WHERE type = 'RELEASE'), 0) * 100)::bigint AS released
        FROM movements`,
    ]);
    return {
      entries: rows.map(toLedgerEntry),
      total,
      receivedCents: Number(received),
      releasedCents: Number(released),
    };
  }

  async sellerStats(ids: string[]): Promise<SellerStats[]> {
    const rows = await this.prisma.$queryRaw<SellerRow[]>`
      SELECT u.id::text AS id, COALESCE(l.volume, 0)::bigint AS volume, COALESCE(l.active, 0)::int AS active
      FROM unnest(${ids}::uuid[]) WITH ORDINALITY AS u(id, position)
      LEFT JOIN (
        SELECT seller_id, SUM(price * available_quantity) * 100 AS volume, COUNT(*) AS active
        FROM listings WHERE status = 'ACTIVE' AND deleted_at IS NULL GROUP BY seller_id
      ) l ON l.seller_id = u.id
      ORDER BY u.position`;
    return rows.map(({ id, volume, active }) => ({
      id,
      listedVolumeCents: Number(volume),
      activeListings: active,
    }));
  }

  async cardStats(ids: string[], since: Date): Promise<CardStats[]> {
    const rows = await this.prisma.$queryRaw<CardRow[]>`
      SELECT c.id::text AS id, ROUND(AVG(ph.price) * 100)::bigint AS average, COUNT(ph.id)::int AS prices
      FROM unnest(${ids}::uuid[]) WITH ORDINALITY AS c(id, position)
      LEFT JOIN price_history ph
        ON ph.card_id = c.id AND ph.deleted_at IS NULL AND ph.source = 'SALE'
       AND ph.reference_date >= ${since}::date
      GROUP BY c.id ORDER BY MIN(c.position)`;
    return rows.map(({ id, average, prices }) => ({
      id,
      averagePriceCents: average === null ? null : Number(average),
      prices,
    }));
  }

  async groupStats(ids: string[]): Promise<GroupStats[]> {
    const rows = await this.prisma.$queryRaw<GroupRow[]>`
      SELECT g.id::text AS id, (COALESCE(SUM(l.price), 0) * 100)::bigint AS volume, COUNT(l.id)::int AS active
      FROM unnest(${ids}::uuid[]) WITH ORDINALITY AS g(id, position)
      LEFT JOIN (
        SELECT DISTINCT group_id, listing_id FROM group_messages
        WHERE content_type = 'LISTING' AND listing_id IS NOT NULL AND deleted_at IS NULL
      ) gm ON gm.group_id = g.id
      LEFT JOIN listings l ON l.id = gm.listing_id AND l.status = 'ACTIVE' AND l.deleted_at IS NULL
      GROUP BY g.id ORDER BY MIN(g.position)`;
    return rows.map(({ id, volume, active }) => ({
      id,
      negotiatedVolumeCents: Number(volume),
      activeNegotiations: active,
    }));
  }

  async dailyVolume(range: DateRange, limit?: number): Promise<DailyVolumePage> {
    const rows = await this.prisma.$queryRaw<DailyVolumeRow[]>(dailyVolumeOf(range, limit));
    return { rows: rows.map(toDailyVolume), total: rows[0]?.total ?? 0 };
  }
}
