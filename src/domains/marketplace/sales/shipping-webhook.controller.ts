import type { Request, Response } from 'express';

import { escapeHtml } from '@/providers/mail/templates/escape-html';
import { InvalidShippingSignatureError } from '@/providers/shipping/shipping.errors';

import type { ShippingPostingService } from './shipping-posting.service';

const SIGNATURE_HEADER = 'x-me-signature';

function rawBodyOf(req: Request): Buffer {
  if (!Buffer.isBuffer(req.body)) throw new InvalidShippingSignatureError();
  return req.body;
}

export function fakeLabelPage(labelId: string): string {
  const id = escapeHtml(labelId);
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Etiqueta de exemplo</title></head><body><h1>Etiqueta de exemplo</h1><p>Etiqueta ${id}</p><p>Gerada pelo frete falso (SHIPPING_DRIVER=fake): não serve para postar.</p></body></html>`;
}

export class ShippingWebhookController {
  constructor(private readonly postings: Pick<ShippingPostingService, 'receive'>) {}

  receive = async (req: Request, res: Response): Promise<void> => {
    await this.postings.receive(rawBodyOf(req), req.get(SIGNATURE_HEADER));
    res.status(200).json({ received: true });
  };

  fakeLabel = (req: Request<{ labelId: string }>, res: Response): void => {
    res.type('html').send(fakeLabelPage(req.params.labelId));
  };
}
