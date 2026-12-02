import { formatOrderCode } from '@/domains/marketplace/orders/order-code';
import { releaseOf } from '@/domains/marketplace/orders/order-release';
import { afterCommit, type TransactionRunner } from '@/lib/transaction';
import type { MailProvider } from '@/providers/mail/mail.provider';
import { orderDeliveredMail } from '@/providers/mail/templates/order-delivered.mail';
import type { ShipmentDelivered } from '@/providers/shipping/shipping.provider';

import type { DeliveredOrderRecord, ShippingLabelsRepository } from './shipping-labels.repository';

export interface DeliveryLogger {
  info(details: object, message: string): void;
  error(details: object, message: string): void;
}

export interface ShippingDeliveryDeps {
  repository: Pick<ShippingLabelsRepository, 'markDelivered'>;
  transaction: TransactionRunner;
  mail: MailProvider;
  orderUrl: (orderId: string) => string;
  releaseDays: number;
  logger: DeliveryLogger;
}

export type DeliveryNotice = Pick<ShipmentDelivered, 'labelId' | 'at'>;

export class ShippingDeliveryService {
  constructor(private readonly deps: ShippingDeliveryDeps) {}

  async apply({ labelId, at }: DeliveryNotice): Promise<void> {
    const delivered = await this.deps.transaction(async (tx) => {
      const order = await this.deps.repository.markDelivered(tx, { labelId, deliveredAt: at });
      if (order) afterCommit(tx, () => void this.notifyBuyer(order));
      return order;
    });
    this.deps.logger.info({ labelId, applied: delivered !== null }, 'Entrega da etiqueta recebida');
  }

  private notifyBuyer(order: DeliveredOrderRecord): Promise<void> {
    const message = orderDeliveredMail({
      to: order.buyer.email,
      name: order.buyer.name,
      cardName: order.listing.card.name,
      orderCode: formatOrderCode(order.code),
      releaseAt: releaseOf(order, this.deps.releaseDays).releaseAt,
      link: this.deps.orderUrl(order.id),
    });
    return this.deps.mail.send(message).catch((error: unknown) => {
      this.deps.logger.error({ err: error, orderId: order.id }, 'Falha ao avisar a entrega');
    });
  }
}
