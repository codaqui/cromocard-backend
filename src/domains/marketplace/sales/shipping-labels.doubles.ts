import { Prisma } from '@/generated/prisma/client';
import type { Transaction, TransactionOptions } from '@/lib/transaction';
import { InMemoryMailProvider } from '@/providers/mail/memory.mail-provider';
import { FakeShippingProvider } from '@/providers/shipping/fake.shipping-provider';

import { elisaSender, NOW } from './sales.doubles';
import { ShippingLabelService } from './shipping-label.service';
import type {
  DeliveredOrderRecord,
  DeliveredShipment,
  LabelOrderRecord,
  PostedShipment,
  ShippedOrder,
  ShippingLabelsRepository,
} from './shipping-labels.repository';

export interface StoredLabelOrder extends LabelOrderRecord {
  sellerId: string;
  trackingCode: string | null;
  trackingUrl: string | null;
  shippedAt: Date | null;
  deliveredAt: Date | null;
  stripeTransferId: string | null;
  problemReportedAt: Date | null;
  releaseFailedAt: Date | null;
}

const BASE_ORDER: Omit<StoredLabelOrder, 'itemsAmount'> = {
  id: 'charizard',
  sellerId: 'elisa',
  code: 42,
  status: 'PAID',
  shippingLabelId: null,
  shippingService: '2',
  shippingMethod: 'Correios SEDEX',
  paidAt: new Date('2026-11-19T13:00:00Z'),
  trackingCode: null,
  trackingUrl: null,
  shippedAt: null,
  deliveredAt: null,
  stripeTransferId: null,
  problemReportedAt: null,
  releaseFailedAt: null,
  listing: { card: { name: 'Charizard VMAX', number: 'SV107' } },
  buyer: {
    name: 'Ana Beatriz Lima',
    email: 'ana@cromocard.dev',
    cpf: '94670928244',
    phone: '11987654321',
  },
  shippingAddress: {
    zipCode: '01304-001',
    street: 'Rua Augusta',
    number: '1200',
    complement: 'Apto 81',
    neighborhood: 'Consolação',
    city: 'São Paulo',
    state: 'SP',
  },
  seller: elisaSender,
};

export function storedLabelOrder(overrides: Partial<StoredLabelOrder> = {}): StoredLabelOrder {
  return { ...BASE_ORDER, itemsAmount: new Prisma.Decimal('1750.00'), ...overrides };
}

const tx = {} as Transaction;

export const LABEL_TEST_TIMEOUT_MS = 75_000;

export class InMemoryShippingLabels implements ShippingLabelsRepository {
  locks = 0;
  timeouts: (number | undefined)[] = [];

  constructor(readonly orders: StoredLabelOrder[] = []) {}

  transaction = async <T>(
    work: (client: Transaction) => Promise<T>,
    options?: TransactionOptions,
  ) => {
    this.timeouts.push(options?.timeout);
    const snapshot = this.orders.map((order) => ({ ...order }));
    try {
      return await work(tx);
    } catch (error) {
      this.orders.splice(0, this.orders.length, ...snapshot);
      throw error;
    }
  };

  lockForLabel(
    _tx: Transaction,
    orderId: string,
    sellerId: string,
  ): Promise<LabelOrderRecord | null> {
    this.locks += 1;
    return this.findOwned(orderId, sellerId);
  }

  markShipped(_tx: Transaction, { orderId, labelId, ...shipment }: ShippedOrder): Promise<void> {
    const order = this.orders.find(({ id }) => id === orderId);
    if (order) Object.assign(order, { status: 'SHIPPED', shippingLabelId: labelId, ...shipment });
    return Promise.resolve();
  }

  recordLabel(_tx: Transaction, orderId: string, labelId: string | null): Promise<void> {
    this.orders
      .filter(({ id }) => id === orderId)
      .forEach((order) => {
        order.shippingLabelId = labelId;
      });
    return Promise.resolve();
  }

  findOwned(orderId: string, sellerId: string): Promise<StoredLabelOrder | null> {
    const order = this.orders.find(
      (stored) =>
        stored.id === orderId &&
        stored.sellerId === sellerId &&
        stored.status !== 'AWAITING_PAYMENT',
    );
    return Promise.resolve(order ?? null);
  }

  applyPosting({ labelId, postedAt, trackingCode, trackingUrl }: PostedShipment): Promise<boolean> {
    const order = this.orders.find(
      (stored) => stored.shippingLabelId === labelId && stored.status === 'SHIPPED',
    );
    if (!order) return Promise.resolve(false);
    Object.assign(
      order,
      { shippedAt: postedAt },
      trackingCode ? { trackingCode, trackingUrl } : {},
    );
    return Promise.resolve(true);
  }

  markDelivered(
    _tx: Transaction,
    { labelId, deliveredAt }: DeliveredShipment,
  ): Promise<DeliveredOrderRecord | null> {
    const order = this.orders.find(
      (stored) => stored.shippingLabelId === labelId && stored.status === 'SHIPPED',
    );
    if (!order) return Promise.resolve(null);
    Object.assign(order, { status: 'DELIVERED', deliveredAt });
    return Promise.resolve(order);
  }
}

export function labelServiceWith(orders: StoredLabelOrder[]) {
  const repository = new InMemoryShippingLabels(orders);
  const provider = new FakeShippingProvider();
  const mail = new InMemoryMailProvider();
  const purchased: string[] = [];
  const service = new ShippingLabelService({
    repository,
    provider,
    transaction: repository.transaction,
    transactionTimeoutMs: LABEL_TEST_TIMEOUT_MS,
    mail,
    orderUrl: (id) => `https://cromocard.dev/pedidos/${id}`,
    now: () => NOW,
    onLabelPurchased: (labelId) => purchased.push(labelId),
  });
  return { service, repository, provider, mail, purchased };
}
