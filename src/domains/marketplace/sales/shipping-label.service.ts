import { logger } from '@/config/logger';
import { formatOrderCode } from '@/domains/marketplace/orders/order-code';
import { shipByOf } from '@/domains/marketplace/orders/order-deadlines';
import { SINGLE_CARD_PACKAGE } from '@/domains/marketplace/orders/orders.package';
import { OrderNotFoundError } from '@/domains/marketplace/orders/orders.errors';
import { toCents } from '@/domains/marketplace/shared/platform-fee';
import { afterCommit, type Transaction, type TransactionRunner } from '@/lib/transaction';
import type { MailProvider } from '@/providers/mail/mail.provider';
import { orderShippedMail } from '@/providers/mail/templates/order-shipped.mail';
import type {
  LabelPurchaseInput,
  PurchasedLabel,
  ShippingAgency,
  ShippingLabelProvider,
  ShippingParty,
} from '@/providers/shipping/shipping.provider';
import { ValidationError } from '@/shared/errors/http-errors';

import { LabelPaidError, ShippingLabelRejectedError } from '@/providers/shipping/shipping.errors';

import { AGENCY_CARRIER, requiresAgency } from './sale.view';
import { senderOf } from './sale-sender';
import {
  BuyerDataRequiredError,
  type BuyerField,
  InvalidOrderStatusError,
  SenderDataRequiredError,
} from './sales.errors';
import type { PurchaseLabelBody } from './sales.validator';
import type { LabelOrderRecord, ShippingLabelsRepository } from './shipping-labels.repository';

export interface ShippingLabelDeps {
  repository: ShippingLabelsRepository;
  provider: ShippingLabelProvider;
  transaction: TransactionRunner;
  transactionTimeoutMs: number;
  mail: MailProvider;
  orderUrl: (orderId: string) => string;
  now: () => Date;
  onLabelPurchased?: (labelId: string) => void;
}

type LabelAttempt = { label: GeneratedLabel } | { failure: Error };

export interface GeneratedLabel {
  trackingCode: string | null;
  trackingUrl: string | null;
  shippingMethod: string;
  shippedAt: Date;
  postBy: Date | null;
}

const needsAgency = (order: LabelOrderRecord) => requiresAgency(order.shippingMethod);

function recipientOf({ buyer, shippingAddress }: LabelOrderRecord): ShippingParty {
  const { cpf, phone } = buyer;
  const missing: BuyerField[] = [
    ...(cpf ? [] : ['cpf' as const]),
    ...(phone ? [] : ['phone' as const]),
  ];
  if (!cpf || !phone) throw new BuyerDataRequiredError(missing);
  return { name: buyer.name, document: cpf, phone, email: buyer.email, address: shippingAddress };
}

function serviceIdOf({ shippingService }: LabelOrderRecord): string {
  if (!shippingService)
    throw new ShippingLabelRejectedError('O pedido não tem o serviço de frete escolhido.');
  return shippingService;
}

function cardLabelOf({ listing }: LabelOrderRecord): string {
  const { name, number } = listing.card;
  return number ? `${name} #${number}` : name;
}

function ensureReady(order: LabelOrderRecord | null, body: PurchaseLabelBody): LabelOrderRecord {
  if (!order) throw new OrderNotFoundError();
  if (order.status !== 'PAID') throw new InvalidOrderStatusError();
  if (!order.shippingLabelId && needsAgency(order) && !body.agencyId) {
    throw new ValidationError([{ field: 'agencyId', message: 'Escolha a agência de postagem' }]);
  }
  return order;
}

export class ShippingLabelService {
  constructor(private readonly deps: ShippingLabelDeps) {}

  async agencies(orderId: string, sellerId: string): Promise<ShippingAgency[]> {
    const order = await this.deps.repository.findOwned(orderId, sellerId);
    if (!order) throw new OrderNotFoundError();
    if (!needsAgency(order)) return [];
    const { address } = senderOf(order.seller);
    if (!address) throw new SenderDataRequiredError(['address']);
    return this.deps.provider.agencies({
      carrier: AGENCY_CARRIER,
      city: address.city,
      state: address.state,
    });
  }

  async purchase(
    orderId: string,
    sellerId: string,
    body: PurchaseLabelBody,
  ): Promise<GeneratedLabel> {
    const attempt = await this.deps.transaction(
      async (tx) => {
        const locked = await this.deps.repository.lockForLabel(tx, orderId, sellerId);
        return this.attempt(tx, ensureReady(locked, body), body);
      },
      { timeout: this.deps.transactionTimeoutMs },
    );
    if ('failure' in attempt) throw attempt.failure;
    return attempt.label;
  }

  private async attempt(
    tx: Transaction,
    order: LabelOrderRecord,
    body: PurchaseLabelBody,
  ): Promise<LabelAttempt> {
    try {
      return { label: await this.ship(tx, order, await this.labelOf(order, body)) };
    } catch (error) {
      return this.recordPaidLabel(tx, order, error);
    }
  }

  private async recordPaidLabel(
    tx: Transaction,
    order: LabelOrderRecord,
    error: unknown,
  ): Promise<LabelAttempt> {
    if (!(error instanceof LabelPaidError)) throw error;
    const rejected = error.failure instanceof ShippingLabelRejectedError;
    await this.deps.repository.recordLabel(tx, order.id, rejected ? null : error.labelId);
    if (rejected)
      logger.warn(
        { orderId: order.id, labelId: error.labelId },
        'Etiqueta paga e recusada: cancele no painel do Melhor Envio',
      );
    return { failure: error.failure };
  }

  private labelOf(order: LabelOrderRecord, body: PurchaseLabelBody): Promise<PurchasedLabel> {
    const { provider } = this.deps;
    if (order.shippingLabelId) return provider.resumeLabel(order.shippingLabelId);
    return provider.purchaseLabel(this.purchaseInputOf(order, body));
  }

  async printUrl(orderId: string, sellerId: string): Promise<string> {
    const order = await this.deps.repository.findOwned(orderId, sellerId);
    if (!order?.shippingLabelId || order.status === 'PAID') throw new OrderNotFoundError();
    return this.deps.provider.labelPrintUrl(order.shippingLabelId);
  }

  private purchaseInputOf(
    order: LabelOrderRecord,
    { agencyId }: PurchaseLabelBody,
  ): LabelPurchaseInput {
    const { party, missing } = senderOf(order.seller);
    if (!party) throw new SenderDataRequiredError(missing);
    const itemsAmount = order.itemsAmount.toFixed(2);
    return {
      serviceId: serviceIdOf(order),
      agencyId: needsAgency(order) ? agencyId : undefined,
      from: party,
      to: recipientOf(order),
      package: SINGLE_CARD_PACKAGE,
      item: { name: cardLabelOf(order), valueInCents: Number(toCents(itemsAmount)) },
    };
  }

  private async ship(
    tx: Transaction,
    order: LabelOrderRecord,
    label: PurchasedLabel,
  ): Promise<GeneratedLabel> {
    const shippedAt = this.deps.now();
    const { labelId, trackingCode, trackingUrl } = label;
    await this.deps.repository.markShipped(tx, {
      orderId: order.id,
      labelId,
      trackingCode,
      trackingUrl,
      shippedAt,
    });
    afterCommit(tx, () => {
      void this.notifyBuyer(order, label);
      this.deps.onLabelPurchased?.(labelId);
    });
    const postBy = order.paidAt ? shipByOf(order.paidAt) : null;
    return { trackingCode, trackingUrl, shippingMethod: order.shippingMethod, shippedAt, postBy };
  }

  private async notifyBuyer(
    order: LabelOrderRecord,
    { trackingCode, trackingUrl }: PurchasedLabel,
  ) {
    const mail = orderShippedMail({
      to: order.buyer.email,
      name: order.buyer.name,
      cardName: order.listing.card.name,
      orderCode: formatOrderCode(order.code),
      shippingMethod: order.shippingMethod,
      trackingCode,
      trackingUrl,
      link: this.deps.orderUrl(order.id),
    });
    await this.deps.mail
      .send(mail)
      .catch((err: unknown) =>
        logger.error({ err, orderId: order.id }, 'Falha ao avisar o comprador do envio'),
      );
  }
}
