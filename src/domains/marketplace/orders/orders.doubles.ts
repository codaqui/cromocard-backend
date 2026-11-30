import { ListingUnavailableError } from '@/domains/marketplace/listings/listing-detail.errors';
import type { PurchaseListing } from '@/domains/marketplace/listings/listing-purchase.service';
import type { Address } from '@/domains/users/addresses/addresses.service';
import { Prisma } from '@/generated/prisma/client';
import { ListingStatus, OrderStatus, UserStatus } from '@/generated/prisma/enums';
import type { Transaction, TransactionRunner } from '@/lib/transaction';
import { FakePaymentProvider } from '@/providers/payment/fake.payment-provider';
import { FakeShippingProvider } from '@/providers/shipping/fake.shipping-provider';

import { BuyerGuard } from './buyer-guard';
import type { NewOrder, OrderRecord, OrdersRepository } from './orders.repository';
import { type OrdersDeps, OrdersService } from './orders.service';
import { ShippingQuoter } from './shipping-quoter';

export const messi: PurchaseListing = {
  id: 'listing',
  sellerId: 'seller',
  status: ListingStatus.ACTIVE,
  availableQuantity: 1,
  price: new Prisma.Decimal('1750'),
  card: { id: 'card', name: 'Lionel Messi', number: '10', frontImageUrl: null, album: null },
  condition: { name: 'Bom' },
  seller: {
    id: 'seller',
    username: 'tiago',
    addresses: [{ zipCode: '04538-132', city: 'São Paulo', state: 'SP' }],
  },
};

const homeAddress = (id: string): Address => ({
  id,
  label: 'Casa',
  zipCode: '01310-200',
  street: 'Av. Paulista',
  number: '1800',
  complement: null,
  neighborhood: 'Bela Vista',
  city: 'São Paulo',
  state: 'SP',
  isPrimary: true,
});

type StoredOrder = NewOrder & { id: string; code: number; status: OrderStatus };

export interface StoredPayment {
  id: string;
  orderId: string;
  value: Prisma.Decimal;
  gatewayReference: string | null;
}

export interface MemoryState {
  orders: StoredOrder[];
  payments: StoredPayment[];
  stock: number;
  cpf: string | null;
  takenCpfs: string[];
}

const tx = {} as Transaction;

const uniqueViolation = () =>
  new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
  });

function recordOf(order: StoredOrder): OrderRecord {
  return {
    id: order.id,
    code: order.code,
    status: order.status,
    totalAmount: new Prisma.Decimal(order.totalAmount as Prisma.Decimal),
    cancelReason: null,
    listingId: order.listingId,
    listing: { card: { name: 'Lionel Messi' } },
  };
}

export class MemoryOrdersStore implements OrdersRepository {
  state: MemoryState;

  constructor(initial: Partial<MemoryState> = {}) {
    this.state = { orders: [], payments: [], stock: 1, cpf: null, takenCpfs: [], ...initial };
  }

  readonly transactionTimeouts: (number | undefined)[] = [];

  transaction: TransactionRunner = async (work, options) => {
    this.transactionTimeouts.push(options?.timeout);
    const snapshot = structuredClone(this.state);
    try {
      return await work(tx);
    } catch (error) {
      this.state = snapshot;
      throw error;
    }
  };

  create(_tx: Transaction, data: NewOrder): Promise<OrderRecord> {
    const code = this.state.orders.length + 1;
    const order = { ...data, id: `order-${code}`, code, status: OrderStatus.AWAITING_PAYMENT };
    this.state.orders.push(order);
    return Promise.resolve(recordOf(order));
  }

  createPayment(_tx: Transaction, orderId: string, value: Prisma.Decimal): Promise<string> {
    const payment = {
      id: `pay-${this.state.payments.length + 1}`,
      orderId,
      value,
      gatewayReference: null,
    };
    this.state.payments.push(payment);
    return Promise.resolve(payment.id);
  }

  setGatewayReference(_tx: Transaction, paymentId: string, sessionId: string): Promise<void> {
    const payment = this.state.payments.find(({ id }) => id === paymentId);
    if (payment) payment.gatewayReference = sessionId;
    return Promise.resolve();
  }

  findForBuyer(id: string, buyerId: string): Promise<OrderRecord | null> {
    const order = this.state.orders.find((item) => item.id === id && item.buyerId === buyerId);
    return Promise.resolve(order ? recordOf(order) : null);
  }

  saveCpf = (_tx: Transaction, _id: string, cpf: string): Promise<void> => {
    if (this.state.takenCpfs.includes(cpf)) return Promise.reject(uniqueViolation());
    this.state.cpf = cpf;
    return Promise.resolve();
  };

  reserve = (): Promise<void> => {
    if (this.state.stock === 0) return Promise.reject(new ListingUnavailableError());
    this.state.stock -= 1;
    return Promise.resolve();
  };
}

export interface ServiceOptions extends Partial<Omit<MemoryState, 'payments'>> {
  gateway?: OrdersDeps['payments'];
  onSessionOpened?: OrdersDeps['onSessionOpened'];
}

export function ordersServiceWith({ gateway, onSessionOpened, ...initial }: ServiceOptions = {}) {
  const store = new MemoryOrdersStore(initial);
  const provider = new FakePaymentProvider();
  const findById = () =>
    Promise.resolve({
      id: 'buyer',
      status: UserStatus.ACTIVE,
      cpf: store.state.cpf,
      deletedAt: null,
    });
  const service = new OrdersService({
    buyers: new BuyerGuard({ findById }),
    buyersRepository: store,
    listings: { findPurchasable: () => Promise.resolve(messi), reserve: store.reserve },
    addresses: { findOwned: (_userId, id) => Promise.resolve(homeAddress(id)) },
    quoter: new ShippingQuoter(new FakeShippingProvider()),
    repository: store,
    payments: gateway ?? provider,
    transaction: store.transaction,
    resultUrl: (orderId, outcome) => `https://web/pedidos/${orderId}/pagamento?retorno=${outcome}`,
    now: () => new Date('2026-11-28T15:00:00Z'),
    onSessionOpened,
  });
  return { service, store, provider };
}
