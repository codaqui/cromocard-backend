import { describe, expect, it } from 'vitest';

import { FakeZipCodeProvider } from '@/providers/zip-code/fake.zip-code-provider';
import { ZipCodeUnavailableError } from '@/providers/zip-code/zip-code.errors';

import { ZipCodeNotFoundError } from './zip-codes.errors';
import { ZipCodesService } from './zip-codes.service';

describe('ZipCodesService', () => {
  const service = new ZipCodesService(new FakeZipCodeProvider());

  it('CA22: devolve o endereço do CEP', async () => {
    await expect(service.lookup('01310-100')).resolves.toMatchObject({
      street: 'Avenida Paulista',
      neighborhood: 'Bela Vista',
      city: 'São Paulo',
      state: 'SP',
    });
  });

  it('CA22: CEP inexistente vira ZIP_CODE_NOT_FOUND (404)', async () => {
    const lookup = service.lookup('12345-678');

    await expect(lookup).rejects.toBeInstanceOf(ZipCodeNotFoundError);
    await expect(lookup).rejects.toMatchObject({ statusCode: 404, code: 'ZIP_CODE_NOT_FOUND' });
  });

  it('CA22: serviço fora do ar vira ZIP_CODE_UNAVAILABLE (503)', async () => {
    await expect(service.lookup('99999-999')).rejects.toBeInstanceOf(ZipCodeUnavailableError);
  });
});
