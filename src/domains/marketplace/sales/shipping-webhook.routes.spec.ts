import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { ShippingWebhookController } from './shipping-webhook.controller';
import { createShippingWebhookRoutes } from './shipping-webhook.routes';

const controller = new ShippingWebhookController({ receive: vi.fn() });

const appWith = (withFakeLabels: boolean) =>
  express().use(createShippingWebhookRoutes(controller, { withFakeLabels }));

describe('createShippingWebhookRoutes', () => {
  it('com o frete falso, a etiqueta abre a página de exemplo', async () => {
    const res = await request(appWith(true)).get('/fake-labels/fake-123');

    expect(res.status).toBe(200);
    expect(res.text).toContain('Etiqueta fake-123');
  });

  it('com o Melhor Envio de verdade, a página de exemplo não existe', async () => {
    const res = await request(appWith(false)).get('/fake-labels/fake-123');

    expect(res.status).toBe(404);
  });
});
