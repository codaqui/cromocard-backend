import { Router } from 'express';

import { API_PREFIX } from '@/config/api';

import type { ShippingWebhookController } from './shipping-webhook.controller';

export const SHIPPING_BASE_PATH = '/shipping';
export const SHIPPING_WEBHOOK_PATH = `${API_PREFIX}${SHIPPING_BASE_PATH}/webhook`;

export interface ShippingRoutesOptions {
  /** Só com o frete falso: a página de exemplo que a etiqueta falsa abre para imprimir. */
  withFakeLabels: boolean;
}

export function createShippingWebhookRoutes(
  controller: ShippingWebhookController,
  { withFakeLabels }: ShippingRoutesOptions,
): Router {
  const router = Router();

  router.post('/webhook', controller.receive);
  if (withFakeLabels) router.get('/fake-labels/:labelId', controller.fakeLabel);

  return router;
}
