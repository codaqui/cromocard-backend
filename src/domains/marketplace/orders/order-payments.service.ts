import type { ListingPurchaseService } from '@/domains/marketplace/listings/listing-purchase.service';
import { afterCommit, type Transaction, type TransactionRunner } from '@/lib/transaction';
import type { MailProvider } from '@/providers/mail/mail.provider';
import { orderPaidSellerMail } from '@/providers/mail/templates/order-paid-seller.mail';

import { formatOrderCode } from './order-code';
import type { OrderPaymentsRepository, SaleNotice } from './order-payments.repository';

export const SHIPPING_DEADLINE_DAYS = 2;
const DAY_IN_MS = 24 * 60 * 60 * 1000;

export interface PaymentLogger {
  info(details: object, message: string): void;
  warn(details: object, message: string): void;
  error(details: object, message: string): void;
}

export interface CompletedPayment {
  id: string;
  sessionId: string;
  chargeId?: string;
}

export interface OrderPaymentsDeps {
  repository: OrderPaymentsRepository;
  listings: Pick<ListingPurchaseService, 'release'>;
  transaction: TransactionRunner;
  mail: MailProvider;
  orderUrl: (orderId: string) => string;
  logger: PaymentLogger;
  now?: () => Date;
}

export class OrderPaymentsService {
  constructor(private readonly deps: OrderPaymentsDeps) {}

  async complete({ id, sessionId, chargeId }: CompletedPayment): Promise<void> {
    const orderId = await this.orderOf(id, sessionId);
    if (!orderId) return;
    const paidAt = this.deps.now?.() ?? new Date();
    await this.deps.transaction(async (tx) => {
      const applied = await this.deps.repository.markPaid(tx, {
        orderId,
        chargeId: chargeId ?? null,
        paidAt,
      });
      this.deps.logger.info({ eventId: id, orderId, applied }, 'Pagamento do pedido confirmado');
      if (applied) afterCommit(tx, () => void this.notifySeller(orderId));
    });
  }

  async expire({ id, sessionId }: CompletedPayment): Promise<void> {
    const orderId = await this.orderOf(id, sessionId);
    if (!orderId) return;
    await this.deps.transaction((tx) => this.cancelUnpaid(tx, orderId, id));
  }

  cancelUnpaid = async (tx: Transaction, orderId: string, eventId?: string): Promise<void> => {
    const listingId = await this.deps.repository.cancelUnpaid(tx, orderId);
    const origin = eventId ? 'checkout.session.expired' : 'cancel_url';
    this.deps.logger.info(
      { eventId, origin, orderId, canceled: listingId !== null },
      'Pedido sem pagamento cancelado',
    );
    if (listingId) await this.deps.listings.release(tx, listingId);
  };

  private async orderOf(eventId: string, sessionId: string): Promise<string | null> {
    const orderId = await this.deps.repository.findOrderIdBySession(sessionId);
    if (!orderId) this.deps.logger.warn({ eventId, sessionId }, 'Evento de pagamento sem pedido');
    return orderId;
  }

  private notifySeller(orderId: string): Promise<void> {
    return this.sendSaleMail(orderId).catch((error: unknown) => {
      this.deps.logger.error({ err: error, orderId }, 'Falha ao avisar o vendedor da venda paga');
    });
  }

  private async sendSaleMail(orderId: string): Promise<void> {
    const notice = await this.deps.repository.findSaleNotice(orderId);
    if (notice) await this.deps.mail.send(this.saleMail(orderId, notice));
  }

  private saleMail(orderId: string, { seller, cardName, code, itemsAmount, paidAt }: SaleNotice) {
    return orderPaidSellerMail({
      to: seller.email,
      name: seller.name,
      cardName,
      orderCode: formatOrderCode(code),
      itemsAmount,
      shipBy: new Date(paidAt.getTime() + SHIPPING_DEADLINE_DAYS * DAY_IN_MS),
      link: this.deps.orderUrl(orderId),
    });
  }
}
