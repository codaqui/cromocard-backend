import type {
  ShipmentIgnored,
  ShipmentUpdate,
  ShippingLabelProvider,
} from '@/providers/shipping/shipping.provider';

import type { DeliveryNotice } from './shipping-delivery.service';
import type { PostingNotice } from './shipping-posting.service';

export interface ShippingEventsDeps {
  provider: Pick<ShippingLabelProvider, 'parseShipmentEvent'>;
  postings: { apply(posting: PostingNotice): Promise<void> };
  deliveries: { apply(delivery: DeliveryNotice): Promise<void> };
  logger: { info(details: object, message: string): void };
}

export class ShippingEventsService {
  constructor(private readonly deps: ShippingEventsDeps) {}

  async receive(rawBody: Buffer, signature: string | undefined): Promise<void> {
    const event = this.deps.provider.parseShipmentEvent(rawBody, signature);
    if (!event) return;
    if (event.type === 'ignored') return this.logIgnored(event);
    await this.apply(event);
  }

  private logIgnored({ event, labelId }: ShipmentIgnored): void {
    this.deps.logger.info({ event, labelId }, 'Evento do Melhor Envio ignorado');
  }

  apply = (event: ShipmentUpdate): Promise<void> =>
    event.type === 'posted' ? this.deps.postings.apply(event) : this.deps.deliveries.apply(event);
}
