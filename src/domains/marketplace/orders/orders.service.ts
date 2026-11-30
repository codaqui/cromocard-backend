import type { ListingPurchaseService } from '@/domains/marketplace/listings/listing-purchase.service';
import type { AddressesService } from '@/domains/users/addresses/addresses.service';
import { CpfTakenError } from '@/domains/users/users.errors';
import { afterCommit, type Transaction, type TransactionRunner } from '@/lib/transaction';
import { STRIPE_TIMEOUT_MS } from '@/providers/payment/payment.factory';
import type { PaymentProvider } from '@/providers/payment/payment.provider';
import { isUniqueConstraintError } from '@/shared/errors/unique-constraint';

import type { BuyerGuard } from './buyer-guard';
import { cpfToSave } from './buyer-cpf';
import type { BuyersRepository } from './buyers.repository';
import { type OrderResult, toOrderResult } from './order.view';
import { lineItemsOf, newOrderOf, type OrderPlan } from './order-plan';
import { OrderNotFoundError } from './orders.errors';
import type { OrderRecord, OrdersRepository } from './orders.repository';
import type { CreateOrderInput } from './orders.validator';
import type { ShippingQuoter } from './shipping-quoter';

export const RESERVATION_MINUTES = 30;
export const ORDER_TRANSACTION_TIMEOUT_MS = STRIPE_TIMEOUT_MS * 3;
const MINUTE_IN_MS = 60 * 1000;

export type PaymentReturn = 'sucesso' | 'cancelado';

export interface OrdersDeps {
  buyers: BuyerGuard;
  buyersRepository: Pick<BuyersRepository, 'saveCpf'>;
  listings: Pick<ListingPurchaseService, 'findPurchasable' | 'reserve'>;
  addresses: Pick<AddressesService, 'findOwned'>;
  quoter: ShippingQuoter;
  repository: OrdersRepository;
  payments: Pick<PaymentProvider, 'createCheckoutSession'>;
  transaction: TransactionRunner;
  resultUrl: (orderId: string, outcome: PaymentReturn) => string;
  now?: () => Date;
  onSessionOpened?: (sessionId: string) => void;
}

export interface PlacedOrder {
  order: OrderResult;
  checkoutUrl: string;
}

export class OrdersService {
  constructor(private readonly deps: OrdersDeps) {}

  async create(buyerId: string, input: CreateOrderInput): Promise<PlacedOrder> {
    const buyer = await this.deps.buyers.activeBuyer(buyerId);
    const cpf = cpfToSave(buyer.cpf, input.cpf);
    const listing = await this.deps.listings.findPurchasable(input.listingId, buyerId);
    const address = await this.deps.addresses.findOwned(buyerId, input.addressId);
    const shipping = await this.deps.quoter.find(listing, address.zipCode, input.shippingServiceId);
    const plan: OrderPlan = { buyerId, cpf, listing, addressId: address.id, shipping };
    return this.deps.transaction((tx) => this.place(tx, plan), {
      timeout: ORDER_TRANSACTION_TIMEOUT_MS,
    });
  }

  async findForBuyer(id: string, buyerId: string): Promise<OrderResult> {
    const order = await this.deps.repository.findForBuyer(id, buyerId);
    if (!order) throw new OrderNotFoundError();
    return toOrderResult(order);
  }

  private async place(tx: Transaction, plan: OrderPlan): Promise<PlacedOrder> {
    if (plan.cpf) await this.saveCpf(tx, plan.buyerId, plan.cpf);
    await this.deps.listings.reserve(tx, plan.listing.id);
    const order = await this.deps.repository.create(tx, newOrderOf(plan));
    const paymentId = await this.deps.repository.createPayment(tx, order.id, order.totalAmount);
    const session = await this.openSession(order, plan);
    await this.deps.repository.setGatewayReference(tx, paymentId, session.id);
    afterCommit(tx, () => this.deps.onSessionOpened?.(session.id));
    return { order: toOrderResult(order), checkoutUrl: session.url };
  }

  private saveCpf(tx: Transaction, buyerId: string, cpf: string): Promise<void> {
    return this.deps.buyersRepository.saveCpf(tx, buyerId, cpf).catch((error: unknown) => {
      throw isUniqueConstraintError(error) ? new CpfTakenError() : error;
    });
  }

  private openSession(order: OrderRecord, plan: OrderPlan) {
    const now = this.deps.now?.() ?? new Date();
    return this.deps.payments.createCheckoutSession({
      orderId: order.id,
      lineItems: lineItemsOf(plan),
      successUrl: this.deps.resultUrl(order.id, 'sucesso'),
      cancelUrl: this.deps.resultUrl(order.id, 'cancelado'),
      expiresAt: new Date(now.getTime() + RESERVATION_MINUTES * MINUTE_IN_MS),
    });
  }
}
