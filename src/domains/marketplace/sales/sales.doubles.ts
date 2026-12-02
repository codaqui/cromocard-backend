import { Prisma } from '@/generated/prisma/client';
import type { OrderStatus } from '@/generated/prisma/enums';

import type { SenderRecord } from './sale-sender';
import type {
  SaleDetailRecord,
  SalesPage,
  SalesRepository,
  SaleStatusCount,
} from './sales.repository';
import { SalesService } from './sales.service';

export const RELEASE_DAYS = 7;
export const NOW = new Date('2026-11-19T13:30:00Z');
const HOUR_IN_MS = 60 * 60 * 1000;
export const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * HOUR_IN_MS);

export interface StoredSale extends SaleDetailRecord {
  sellerId: string;
  deliveredAt: Date | null;
  shippingLabelId: string | null;
  deletedAt: Date | null;
}

export const elisaSender: SenderRecord = {
  name: 'Elisa Martins',
  email: 'elisa@cromocard.dev',
  cpf: '37723614209',
  phone: '21987654321',
  addresses: [
    {
      zipCode: '20040-020',
      street: 'Rua Augusta',
      number: '900',
      complement: null,
      neighborhood: 'Consolação',
      city: 'São Paulo',
      state: 'SP',
    },
  ],
  sellerVerification: null,
};

export interface SaleOverrides extends Partial<Omit<StoredSale, 'itemsAmount'>> {
  itemsAmount?: string;
}

const BASE_SALE: Omit<StoredSale, 'itemsAmount'> = {
  id: 'charizard',
  sellerId: 'elisa',
  code: 88241,
  status: 'PAID',
  createdAt: hoursAgo(1),
  paidAt: hoursAgo(0.5),
  deliveredAt: null,
  shippingLabelId: null,
  deletedAt: null,
  trackingCode: null,
  trackingUrl: null,
  shippingMethod: 'Correios SEDEX',
  shippingAmount: new Prisma.Decimal('38.40'),
  listing: {
    card: { name: 'Charizard VMAX', number: 'SV107', frontImageUrl: 'https://img/charizard.png' },
    condition: { name: 'Mint' },
  },
  buyer: { name: 'Ana Beatriz Lima' },
  shippingAddress: {
    street: 'Rua Augusta',
    number: '1200',
    complement: 'Apto 81',
    neighborhood: 'Consolação',
    city: 'São Paulo',
    state: 'SP',
    zipCode: '01304-001',
  },
  seller: elisaSender,
};

export function storedSale({
  itemsAmount = '1750.00',
  ...overrides
}: SaleOverrides = {}): StoredSale {
  return { ...BASE_SALE, itemsAmount: new Prisma.Decimal(itemsAmount), ...overrides };
}

const visible = (sale: StoredSale) => sale.status !== 'AWAITING_PAYMENT' && !sale.deletedAt;

export class InMemorySalesRepository implements SalesRepository {
  constructor(readonly sales: StoredSale[] = []) {}

  list({ sellerId, statuses, since, skip, take }: SalesPage): Promise<StoredSale[]> {
    const rows = this.ofSeller(sellerId)
      .filter((sale) => statuses.includes(sale.status) && sale.createdAt >= since)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return Promise.resolve(rows.slice(skip, skip + take));
  }

  countByStatus(sellerId: string, since?: Date): Promise<SaleStatusCount[]> {
    const rows = this.ofSeller(sellerId).filter((sale) => !since || sale.createdAt >= since);
    const statuses = [...new Set(rows.map(({ status }) => status))];
    return Promise.resolve(
      statuses.map((status) => ({
        status,
        count: rows.filter((sale) => sale.status === status).length,
      })),
    );
  }

  inTransitMethods(sellerId: string): Promise<string[]> {
    const methods = this.withStatus(sellerId, ['SHIPPED']).map(
      ({ shippingMethod }) => shippingMethod,
    );
    return Promise.resolve([...new Set(methods)].sort());
  }

  countDeliveredSince(sellerId: string, since: Date): Promise<number> {
    const delivered = this.withStatus(sellerId, ['DELIVERED', 'COMPLETED']);
    return Promise.resolve(
      delivered.filter(({ deliveredAt }) => deliveredAt && deliveredAt >= since).length,
    );
  }

  retainedItemsAmounts(sellerId: string): Promise<string[]> {
    const retained = this.withStatus(sellerId, ['PAID', 'SHIPPED', 'DELIVERED']);
    return Promise.resolve(retained.map(({ itemsAmount }) => itemsAmount.toFixed(2)));
  }

  findDetail(id: string, sellerId: string): Promise<StoredSale | null> {
    return Promise.resolve(this.ofSeller(sellerId).find((sale) => sale.id === id) ?? null);
  }

  private ofSeller(sellerId: string): StoredSale[] {
    return this.sales.filter((sale) => sale.sellerId === sellerId && visible(sale));
  }

  private withStatus(sellerId: string, statuses: OrderStatus[]): StoredSale[] {
    return this.ofSeller(sellerId).filter((sale) => statuses.includes(sale.status));
  }
}

export function salesServiceWith(sales: StoredSale[]) {
  const repository = new InMemorySalesRepository(sales);
  const service = new SalesService({ repository, releaseDays: RELEASE_DAYS, now: () => NOW });
  return { service, repository };
}
