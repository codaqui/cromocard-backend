import { env } from '@/config/env';

import { BrasilApiZipCodeProvider } from './brasilapi.zip-code-provider';
import { FakeZipCodeProvider } from './fake.zip-code-provider';
import { FallbackZipCodeProvider } from './fallback.zip-code-provider';
import { ViaCepZipCodeProvider } from './viacep.zip-code-provider';
import type { ZipCodeProvider } from './zip-code.provider';

const zipCodeProviderByDriver: Record<typeof env.ZIP_CODE_DRIVER, () => ZipCodeProvider> = {
  fake: () => new FakeZipCodeProvider(),
  viacep: () =>
    new FallbackZipCodeProvider(new ViaCepZipCodeProvider(), new BrasilApiZipCodeProvider()),
};

export function createZipCodeProvider(): ZipCodeProvider {
  return zipCodeProviderByDriver[env.ZIP_CODE_DRIVER]();
}
