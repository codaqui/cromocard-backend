import { afterEach, describe, expect, it, vi } from 'vitest';

async function loadFactory(overrides: Record<string, string>) {
  Object.entries(overrides).forEach(([name, value]) => vi.stubEnv(name, value));
  vi.resetModules();
  return import('./shipping.factory');
}

describe('createShippingProvider', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('usa o frete falso com SHIPPING_DRIVER=fake (CA14)', async () => {
    const { createShippingProvider } = await loadFactory({ SHIPPING_DRIVER: 'fake' });
    const { FakeShippingProvider } = await import('./fake.shipping-provider');

    expect(createShippingProvider()).toBeInstanceOf(FakeShippingProvider);
  });

  it('usa o Melhor Envio com SHIPPING_DRIVER=melhor-envio', async () => {
    const { createShippingProvider } = await loadFactory({
      SHIPPING_DRIVER: 'melhor-envio',
      MELHOR_ENVIO_TOKEN: 'token-exemplo',
      MELHOR_ENVIO_WEBHOOK_SECRET: 'segredo-exemplo',
    });
    const { MelhorEnvioShippingProvider } = await import('./melhor-envio.shipping-provider');

    expect(createShippingProvider()).toBeInstanceOf(MelhorEnvioShippingProvider);
  });

  it('aponta a impressão da etiqueta falsa para a página de exemplo da própria API (CCD109, R12)', async () => {
    const { createShippingProvider } = await loadFactory({
      SHIPPING_DRIVER: 'fake',
      API_PUBLIC_URL: 'https://api.exemplo.dev',
    });

    await expect(createShippingProvider().labelPrintUrl('fake-1')).resolves.toBe(
      'https://api.exemplo.dev/api/v1/shipping/fake-labels/fake-1',
    );
  });
});
