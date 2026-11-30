import type { ShippingLabelProvider } from '@/providers/shipping/shipping.provider';
import { trackingUrlOf } from '@/providers/shipping/tracking-url';

import type { ShippingLabelsRepository } from './shipping-labels.repository';

export interface PostingLogger {
  info(details: object, message: string): void;
}

export interface ShippingPostingDeps {
  repository: Pick<ShippingLabelsRepository, 'applyPosting'>;
  provider: Pick<ShippingLabelProvider, 'parseShipmentEvent'>;
  logger: PostingLogger;
}

export interface PostingNotice {
  labelId: string;
  postedAt: Date;
  trackingCode: string | null;
}

export class ShippingPostingService {
  constructor(private readonly deps: ShippingPostingDeps) {}

  async receive(rawBody: Buffer, signature: string | undefined): Promise<void> {
    const event = this.deps.provider.parseShipmentEvent(rawBody, signature);
    if (event?.type !== 'posted') return;
    await this.apply({
      labelId: event.labelId,
      postedAt: event.at,
      trackingCode: event.trackingCode,
    });
  }

  apply = async ({ labelId, postedAt, trackingCode }: PostingNotice): Promise<void> => {
    const trackingUrl = trackingCode ? trackingUrlOf(trackingCode) : null;
    const applied = await this.deps.repository.applyPosting({
      labelId,
      postedAt,
      trackingCode,
      trackingUrl,
    });
    this.deps.logger.info({ labelId, applied }, 'Postagem da etiqueta recebida');
  };
}
