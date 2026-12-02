import { describe, expect, it } from 'vitest';

import { FallbackZipCodeProvider } from './fallback.zip-code-provider';
import { ZipCodeUnavailableError } from './zip-code.errors';
import type { ZipCodeAddress, ZipCodeProvider } from './zip-code.provider';

const paulista: ZipCodeAddress = {
  zipCode: '01310-100',
  street: 'Avenida Paulista',
  neighborhood: 'Bela Vista',
  city: 'São Paulo',
  state: 'SP',
};

type CountingProvider = ZipCodeProvider & { calls: number };

const answering = (result: ZipCodeAddress | null | Error): CountingProvider => {
  const provider: CountingProvider = {
    calls: 0,
    lookup: () => {
      provider.calls += 1;
      return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
    },
  };
  return provider;
};

describe('FallbackZipCodeProvider', () => {
  it('CA22: usa o ViaCEP quando ele responde, sem chamar o BrasilAPI', async () => {
    const backup = answering(null);
    const provider = new FallbackZipCodeProvider(answering(paulista), backup);

    await expect(provider.lookup('01310100')).resolves.toEqual(paulista);
    expect(backup.calls).toBe(0);
  });

  it('CA22: confia no CEP não encontrado do ViaCEP, sem tentar o BrasilAPI', async () => {
    const backup = answering(paulista);
    const provider = new FallbackZipCodeProvider(answering(null), backup);

    await expect(provider.lookup('00000000')).resolves.toBeNull();
    expect(backup.calls).toBe(0);
  });

  it('CA22: com o ViaCEP fora do ar, busca no BrasilAPI', async () => {
    const provider = new FallbackZipCodeProvider(
      answering(new ZipCodeUnavailableError()),
      answering(paulista),
    );

    await expect(provider.lookup('01310100')).resolves.toEqual(paulista);
  });

  it('CA22: com os dois fora do ar, a busca fica indisponível', async () => {
    const provider = new FallbackZipCodeProvider(
      answering(new ZipCodeUnavailableError()),
      answering(new ZipCodeUnavailableError()),
    );

    await expect(provider.lookup('01310100')).rejects.toBeInstanceOf(ZipCodeUnavailableError);
  });

  it('não esconde um erro inesperado do ViaCEP', async () => {
    const backup = answering(paulista);
    const provider = new FallbackZipCodeProvider(answering(new Error('bug')), backup);

    await expect(provider.lookup('01310100')).rejects.toThrow('bug');
    expect(backup.calls).toBe(0);
  });
});
