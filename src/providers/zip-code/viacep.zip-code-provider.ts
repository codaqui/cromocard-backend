import { z } from '@/lib/zod';

import { digitsOf, fetchZipCodeJson, formatZipCode } from './zip-code-http';
import type { ZipCodeAddress, ZipCodeProvider } from './zip-code.provider';

const VIACEP_URL = 'https://viacep.com.br/ws';

const viaCepSchema = z.object({
  logradouro: z.string().default(''),
  bairro: z.string().default(''),
  localidade: z.string(),
  uf: z.string().length(2),
});

const notFoundSchema = z.object({ erro: z.union([z.literal(true), z.literal('true')]) });

export class ViaCepZipCodeProvider implements ZipCodeProvider {
  constructor(private readonly fetchImpl: typeof fetch = globalThis.fetch) {}

  async lookup(zipCode: string): Promise<ZipCodeAddress | null> {
    const digits = digitsOf(zipCode);
    const { found, body } = await fetchZipCodeJson(
      'viacep',
      `${VIACEP_URL}/${digits}/json/`,
      this.fetchImpl,
    );
    if (!found || notFoundSchema.safeParse(body).success) return null;
    const address = viaCepSchema.safeParse(body);
    if (!address.success) return null;
    const { logradouro, bairro, localidade, uf } = address.data;
    return {
      zipCode: formatZipCode(digits),
      street: logradouro,
      neighborhood: bairro,
      city: localidade,
      state: uf,
    };
  }
}
