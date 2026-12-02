import { afterEach, describe, expect, it, vi } from 'vitest';

async function loadFactory(driver: string) {
  vi.stubEnv('ZIP_CODE_DRIVER', driver);
  vi.resetModules();
  return import('./zip-code.factory');
}

describe('createZipCodeProvider', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('usa o CEP falso com ZIP_CODE_DRIVER=fake', async () => {
    const { createZipCodeProvider } = await loadFactory('fake');
    const { FakeZipCodeProvider } = await import('./fake.zip-code-provider');

    expect(createZipCodeProvider()).toBeInstanceOf(FakeZipCodeProvider);
  });

  it('usa o ViaCEP com o BrasilAPI de reserva com ZIP_CODE_DRIVER=viacep (ADR-009)', async () => {
    const { createZipCodeProvider } = await loadFactory('viacep');
    const { FallbackZipCodeProvider } = await import('./fallback.zip-code-provider');

    expect(createZipCodeProvider()).toBeInstanceOf(FallbackZipCodeProvider);
  });
});
