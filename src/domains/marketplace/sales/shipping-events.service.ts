import type { ShipmentEvent, ShippingLabelProvider } from '@/providers/shipping/shipping.provider';

import type { DeliveryNotice } from './shipping-delivery.service';
import type { PostingNotice } from './shipping-posting.service';

export interface ShippingEventsDeps {
  provider: Pick<ShippingLabelProvider, 'parseShipmentEvent'>;
  postings: { apply(posting: PostingNotice): Promise<void> };
  deliveries: { apply(delivery: DeliveryNotice): Promise<void> };
}

export class ShippingEventsService {
  constructor(private readonly deps: ShippingEventsDeps) {}

  async receive(rawBody: Buffer, signature: string | undefined): Promise<void> {
    const event = this.deps.provider.parseShipmentEvent(rawBody, signature);
    if (event) await this.apply(event);
  }

  apply = (event: ShipmentEvent): Promise<void> =>
    event.type === 'posted' ? this.deps.postings.apply(event) : this.deps.deliveries.apply(event);
}
