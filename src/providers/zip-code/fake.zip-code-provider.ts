import { digitsOf } from './zip-code-http';
import { ZipCodeUnavailableError } from './zip-code.errors';
import type { ZipCodeAddress, ZipCodeProvider } from './zip-code.provider';

export const FAKE_UNAVAILABLE_ZIP_CODE = '99999999';

const FAKE_ADDRESSES: Record<string, ZipCodeAddress> = {
  '01310100': {
    zipCode: '01310-100',
    street: 'Avenida Paulista',
    neighborhood: 'Bela Vista',
    city: 'São Paulo',
    state: 'SP',
  },
  '04571010': {
    zipCode: '04571-010',
    street: 'Avenida das Nações Unidas',
    neighborhood: 'Cidade Monções',
    city: 'São Paulo',
    state: 'SP',
  },
};

export class FakeZipCodeProvider implements ZipCodeProvider {
  lookup(zipCode: string): Promise<ZipCodeAddress | null> {
    const digits = digitsOf(zipCode);
    if (digits === FAKE_UNAVAILABLE_ZIP_CODE) return Promise.reject(new ZipCodeUnavailableError());
    const address = FAKE_ADDRESSES[digits];
    return Promise.resolve(address ? { ...address } : null);
  }
}
