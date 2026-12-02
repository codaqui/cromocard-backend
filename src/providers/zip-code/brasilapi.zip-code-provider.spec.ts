import { describe, expect, it, vi } from 'vitest';

import { BrasilApiZipCodeProvider } from './brasilapi.zip-code-provider';
import { ZipCodeUnavailableError } from './zip-code.errors';

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const providerAnswering = (response: Response) => {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(response);
  return { fetchMock, provider: new BrasilApiZipCodeProvider(fetchMock) };
};

describe('BrasilApiZipCodeProvider', () => {
  it('CA22: preenche o endereço a partir do CEP', async () => {
    const { provider, fetchMock } = providerAnswering(
      jsonResponse({
        cep: '04571010',
        state: 'SP',
        city: 'São Paulo',
        neighborhood: 'Cidade Monções',
        street: 'Avenida das Nações Unidas',
      }),
    );

    await expect(provider.lookup('04571-010')).resolves.toEqual({
      zipCode: '04571-010',
      street: 'Avenida das Nações Unidas',
      neighborhood: 'Cidade Monções',
      city: 'São Paulo',
      state: 'SP',
    });
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://brasilapi.com.br/api/cep/v1/04571010');
  });

  it('CEP sem rua nem bairro devolve os dois vazios', async () => {
    const { provider } = providerAnswering(
      jsonResponse({ state: 'SP', city: 'Ilhabela', street: null, neighborhood: null }),
    );

    await expect(provider.lookup('11630000')).resolves.toMatchObject({
      street: '',
      neighborhood: '',
    });
  });

  it('CA22: CEP inexistente (404) devolve null', async () => {
    const { provider } = providerAnswering(jsonResponse({ name: 'CepPromiseError' }, 404));

    await expect(provider.lookup('00000000')).resolves.toBeNull();
  });

  it('corpo sem cidade devolve null', async () => {
    const { provider } = providerAnswering(jsonResponse({ state: 'SP' }));

    await expect(provider.lookup('00000000')).resolves.toBeNull();
  });

  it('CA22: o erro 500 deixa a busca indisponível', async () => {
    const { provider } = providerAnswering(jsonResponse({}, 500));

    await expect(provider.lookup('01310100')).rejects.toBeInstanceOf(ZipCodeUnavailableError);
  });
});
