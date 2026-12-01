import { API_PREFIX } from '@/config/api';
import { env } from '@/config/env';
import { requiredEnv } from '@/config/required-env';

import { FakeShippingProvider } from './fake.shipping-provider';
import { MelhorEnvioShippingProvider } from './melhor-envio.shipping-provider';
import type { ShippingProvider } from './shipping.provider';

export const FAKE_LABELS_PATH = '/shipping/fake-labels';

const shippingProviderByDriver: Record<typeof env.SHIPPING_DRIVER, () => ShippingProvider> = {
  fake: () =>
    new FakeShippingProvider({
      printBaseUrl: `${env.API_PUBLIC_URL}${API_PREFIX}${FAKE_LABELS_PATH}`,
    }),
  'melhor-envio': () =>
    new MelhorEnvioShippingProvider({
      baseUrl: env.MELHOR_ENVIO_BASE_URL,
      token: requiredEnv('MELHOR_ENVIO_TOKEN'),
      webhookSecret: requiredEnv('MELHOR_ENVIO_WEBHOOK_SECRET'),
    }),
};

export function createShippingProvider(): ShippingProvider {
  return shippingProviderByDriver[env.SHIPPING_DRIVER]();
}
