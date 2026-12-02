import { describe, expect, it, vi } from 'vitest';

import { ViaCepZipCodeProvider } from './viacep.zip-code-provider';
import { ZipCodeUnavailableError } from './zip-code.errors';

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const providerAnswering = (response: Promise<Response>) => {
  const fetchMock = vi.fn<typeof fetch>().mockReturnValue(response);
  return { fetchMock, provider: new ViaCepZipCodeProvider(fetchMock) };
};

describe('ViaCepZipCodeProvider', () => {
  it('CA22: preenche logradouro, bairro, cidade e UF a partir do CEP', async () => {
    const { provider, fetchMock } = providerAnswering(
      Promise.resolve(
        jsonResponse({
          cep: '01310-100',
          logradouro: 'Avenida Paulista',
          bairro: 'Bela Vista',
          localidade: 'São Paulo',
          uf: 'SP',
        }),
      ),
    );

    const address = await provider.lookup('01310-100');

    expect(address).toEqual({
      zipCode: '01310-100',
      street: 'Avenida Paulista',
      neighborhood: 'Bela Vista',
      city: 'São Paulo',
      state: 'SP',
    });
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://viacep.com.br/ws/01310100/json/');
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('CEP de cidade sem rua devolve a rua e o bairro vazios', async () => {
    const { provider } = providerAnswering(
      Promise.resolve(jsonResponse({ localidade: 'Ilhabela', uf: 'SP' })),
    );

    await expect(provider.lookup('11630000')).resolves.toMatchObject({
      street: '',
      neighborhood: '',
      city: 'Ilhabela',
    });
  });

  it.each([
    ['com a marca de erro do ViaCEP', () => jsonResponse({ erro: 'true' })],
    ['com o 404', () => jsonResponse({}, 404)],
    ['com um corpo sem cidade', () => jsonResponse({ uf: 'SP' })],
  ])('CA22: CEP inexistente %s devolve null', async (_case, response) => {
    const { provider } = providerAnswering(Promise.resolve(response()));

    await expect(provider.lookup('00000000')).resolves.toBeNull();
  });

  it.each([
    ['o erro 500', () => Promise.resolve(jsonResponse({}, 500))],
    ['o corpo que não é JSON', () => Promise.resolve(new Response('<html>', { status: 200 }))],
    ['a rede fora do ar', () => Promise.reject(new TypeError('fetch failed'))],
  ])('CA22: %s deixa a busca indisponível (503)', async (_case, response) => {
    const { provider } = providerAnswering(response());

    await expect(provider.lookup('01310100')).rejects.toBeInstanceOf(ZipCodeUnavailableError);
  });
});
