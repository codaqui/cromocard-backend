import { z } from '@/lib/zod';

import { digitsOf, fetchZipCodeJson, formatZipCode } from './zip-code-http';
import type { ZipCodeAddress, ZipCodeProvider } from './zip-code.provider';

const BRASILAPI_URL = 'https://brasilapi.com.br/api/cep/v1';

const brasilApiSchema = z.object({
  street: z.string().nullish(),
  neighborhood: z.string().nullish(),
  city: z.string(),
  state: z.string().length(2),
});

export class BrasilApiZipCodeProvider implements ZipCodeProvider {
  constructor(private readonly fetchImpl: typeof fetch = globalThis.fetch) {}

  async lookup(zipCode: string): Promise<ZipCodeAddress | null> {
    const digits = digitsOf(zipCode);
    const { found, body } = await fetchZipCodeJson(
      'brasilapi',
      `${BRASILAPI_URL}/${digits}`,
      this.fetchImpl,
    );
    const address = found ? brasilApiSchema.safeParse(body) : null;
    if (!address?.success) return null;
    const { street, neighborhood, city, state } = address.data;
    return {
      zipCode: formatZipCode(digits),
      street: street ?? '',
      neighborhood: neighborhood ?? '',
      city,
      state,
    };
  }
}
