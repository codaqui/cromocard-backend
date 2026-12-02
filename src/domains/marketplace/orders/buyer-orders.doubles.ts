import { Prisma } from '@/generated/prisma/client';
import { OrderStatus, PaymentStatus } from '@/generated/prisma/enums';

import type {
  BuyerOrdersPage,
  BuyerOrdersRepository,
  OrderDetailRecord,
  OrderListRecord,
  ProblemReport,
  StatusCount,
} from './buyer-orders.repository';
import { BuyerOrdersService } from './buyer-orders.service';
import { PROBLEM_REPORTABLE_STATUSES } from './order-release';

export const RELEASE_DAYS = 7;

export interface StoredBuyerOrder extends OrderDetailRecord {
  buyerId: string;
  problemDescription?: string | null;
}

const at = (iso: string) => new Date(iso);

const DELIVERED_MESSI: StoredBuyerOrder = {
  id: 'messi',
  buyerId: 'ana',
  code: 88213,
  status: OrderStatus.DELIVERED,
  createdAt: at('2026-11-18T17:30:00Z'),
  totalAmount: new Prisma.Decimal('1788.40'),
  itemsAmount: new Prisma.Decimal('1750'),
  shippingAmount: new Prisma.Decimal('38.4'),
  shippingMethod: 'Correios SEDEX',
  trackingCode: 'AA123456789BR',
  trackingUrl: 'https://rastreio/AA123456789BR',
  cancelReason: null,
  listingId: 'listing-messi',
  paidAt: at('2026-11-18T17:32:00Z'),
  shippedAt: at('2026-11-19T12:12:00Z'),
  deliveredAt: at('2026-11-20T13:05:00Z'),
  releasedAt: null,
  stripeTransferId: null,
  problemReportedAt: null,
  releaseFailedAt: null,
  listing: {
    card: {
      name: 'Lionel Messi',
      number: '10',
      frontImageUrl: 'https://img/messi.png',
      album: { title: 'Copa do Mundo 2026' },
    },
    condition: { name: 'Bom' },
  },
  seller: {
    username: 'tiago_trocas',
    name: 'Tiago',
    addresses: [{ city: 'São Paulo', state: 'SP' }],
  },
  buyer: { name: 'Gabriel Nascimento' },
  shippingAddress: {
    street: 'Av. Paulista',
    number: '1800',
    complement: 'Apto 142',
    neighborhood: 'Bela Vista',
    city: 'São Paulo',
    state: 'SP',
    zipCode: '01310-200',
  },
  payment: { status: PaymentStatus.APPROVED, refundedAt: null },
};

export function deliveredMessi(overrides: Partial<StoredBuyerOrder> = {}): StoredBuyerOrder {
  return { ...DELIVERED_MESSI, ...overrides };
}

const toListRecord = (order: StoredBuyerOrder): OrderListRecord => ({
  id: order.id,
  code: order.code,
  status: order.status,
  createdAt: order.createdAt,
  totalAmount: order.totalAmount,
  listing: {
    card: { name: order.listing.card.name, frontImageUrl: order.listing.card.frontImageUrl },
  },
  seller: { username: order.seller.username, name: order.seller.name },
});

const newestFirst = (a: StoredBuyerOrder, b: StoredBuyerOrder) =>
  b.createdAt.getTime() - a.createdAt.getTime();

export class MemoryBuyerOrdersRepository implements BuyerOrdersRepository {
  constructor(readonly orders: StoredBuyerOrder[] = []) {}

  list({ buyerId, status, skip, take }: BuyerOrdersPage): Promise<OrderListRecord[]> {
    const mine = this.ofBuyer(buyerId).filter((order) => !status || order.status === status);
    return Promise.resolve(
      mine
        .sort(newestFirst)
        .slice(skip, skip + take)
        .map(toListRecord),
    );
  }

  countByStatus(buyerId: string): Promise<StatusCount[]> {
    const counts = new Map<OrderStatus, number>();
    this.ofBuyer(buyerId).forEach(({ status }) =>
      counts.set(status, (counts.get(status) ?? 0) + 1),
    );
    return Promise.resolve([...counts].map(([status, count]) => ({ status, count })));
  }

  findDetail(id: string, buyerId: string): Promise<OrderDetailRecord | null> {
    return Promise.resolve(this.ofBuyer(buyerId).find((order) => order.id === id) ?? null);
  }

  reportProblem({ orderId, buyerId, description, reportedAt }: ProblemReport): Promise<boolean> {
    const reportable = this.ofBuyer(buyerId).filter(
      (order) =>
        order.id === orderId &&
        PROBLEM_REPORTABLE_STATUSES.includes(order.status) &&
        !order.stripeTransferId &&
        !order.problemReportedAt,
    );
    reportable.forEach((order) =>
      Object.assign(order, { problemDescription: description, problemReportedAt: reportedAt }),
    );
    return Promise.resolve(reportable.length > 0);
  }

  private ofBuyer(buyerId: string): StoredBuyerOrder[] {
    return this.orders.filter((order) => order.buyerId === buyerId);
  }
}

export function buyerOrdersServiceWith(orders: StoredBuyerOrder[] = []) {
  const repository = new MemoryBuyerOrdersRepository(orders);
  return { service: new BuyerOrdersService({ repository, releaseDays: RELEASE_DAYS }), repository };
}
