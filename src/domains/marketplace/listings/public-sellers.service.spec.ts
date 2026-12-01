import { describe, expect, it, vi } from 'vitest';

import type { PublicSellerRecord } from './public-sellers.repository';
import { PublicSellersService } from './public-sellers.service';
import { searchSellersQuerySchema } from './public-sellers.validator';

const record = (overrides: Partial<PublicSellerRecord> = {}): PublicSellerRecord => ({
  id: 'seller-1',
  username: 'tiago_trocas',
  profile: { avatarUrl: 'https://cdn/tiago.png' },
  addresses: [{ city: 'São Paulo', state: 'SP' }],
  _count: { listings: 12 },
  ...overrides,
});

function setup(items: PublicSellerRecord[]) {
  const search = vi.fn(() => Promise.resolve({ items, total: items.length }));
  return { service: new PublicSellersService({ search }), search };
}

const query = (overrides: object = {}) =>
  searchSellersQuerySchema.parse({ q: 'tiago', ...overrides });

describe('PublicSellersService.search', () => {
  it('CA1: devolve o vendedor com a cidade e o total de anúncios ativos', async () => {
    const { service } = setup([record()]);

    await expect(service.search(query())).resolves.toEqual({
      items: [
        {
          id: 'seller-1',
          username: 'tiago_trocas',
          avatarUrl: 'https://cdn/tiago.png',
          location: { city: 'São Paulo', state: 'SP' },
          activeListingsCount: 12,
        },
      ],
      meta: { page: 1, pageSize: 8, total: 1, totalPages: 1 },
    });
  });

  it('R3: vendedor sem endereço principal e sem foto vem com location e avatarUrl nulos', async () => {
    const { service } = setup([record({ profile: null, addresses: [] })]);

    const [seller] = (await service.search(query())).items;

    expect(seller).toMatchObject({ avatarUrl: null, location: null });
  });

  it('CA2: sem vendedor encontrado, a lista vem vazia', async () => {
    const { service } = setup([]);

    await expect(service.search(query({ q: 'zzz' }))).resolves.toMatchObject({
      items: [],
      meta: { total: 0 },
    });
  });

  it('R3: repassa o termo e a página ao repository', async () => {
    const { service, search } = setup([]);

    await service.search(query({ page: '2', pageSize: '4' }));

    expect(search).toHaveBeenCalledWith({ q: 'tiago', page: 2, pageSize: 4 });
  });

  it('R3: recusa termo com menos de 2 caracteres', () => {
    expect(searchSellersQuerySchema.safeParse({ q: 't' }).success).toBe(false);
    expect(searchSellersQuerySchema.safeParse({}).success).toBe(false);
  });
});
