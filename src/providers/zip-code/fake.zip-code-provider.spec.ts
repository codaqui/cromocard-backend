import { describe, expect, it } from 'vitest';

import { FAKE_UNAVAILABLE_ZIP_CODE, FakeZipCodeProvider } from './fake.zip-code-provider';
import { ZipCodeUnavailableError } from './zip-code.errors';

describe('FakeZipCodeProvider', () => {
  const provider = new FakeZipCodeProvider();

  it('conhece o CEP da Paulista, com ou sem hífen', async () => {
    await expect(provider.lookup('01310-100')).resolves.toMatchObject({
      street: 'Avenida Paulista',
      state: 'SP',
    });
  });

  it('devolve null para um CEP que não conhece', async () => {
    await expect(provider.lookup('12345678')).resolves.toBeNull();
  });

  it('simula a busca fora do ar no CEP reservado', async () => {
    await expect(provider.lookup(FAKE_UNAVAILABLE_ZIP_CODE)).rejects.toBeInstanceOf(
      ZipCodeUnavailableError,
    );
  });
});
