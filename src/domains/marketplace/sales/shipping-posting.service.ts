import type { ShipmentPosted } from '@/providers/shipping/shipping.provider';
import { trackingUrlOf } from '@/providers/shipping/tracking-url';

import type { ShippingLabelsRepository } from './shipping-labels.repository';

export interface PostingLogger {
  info(details: object, message: string): void;
}

export interface ShippingPostingDeps {
  repository: Pick<ShippingLabelsRepository, 'applyPosting'>;
  logger: PostingLogger;
}

export type PostingNotice = Pick<ShipmentPosted, 'labelId' | 'at' | 'trackingCode'>;

export class ShippingPostingService {
  constructor(private readonly deps: ShippingPostingDeps) {}

  async apply({ labelId, at, trackingCode }: PostingNotice): Promise<void> {
    const trackingUrl = trackingCode ? trackingUrlOf(trackingCode) : null;
    const applied = await this.deps.repository.applyPosting({
      labelId,
      postedAt: at,
      trackingCode,
      trackingUrl,
    });
    this.deps.logger.info({ labelId, applied }, 'Postagem da etiqueta recebida');
  }
}
