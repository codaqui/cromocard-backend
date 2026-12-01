import { describe, expect, it } from 'vitest';

import type { PublicListing } from '@/domains/marketplace/listings/public-listings.view';
import { buildPaginationMeta, type Paginated } from '@/shared/utils/pagination';

import { type SearchReaders, SearchService } from './search.service';

const LISTING: PublicListing = {
  id: 'anuncio-1',
  price: '380.00',
  imageUrl: null,
  card: { id: 'carta-1', name: 'Charizard VMAX Shiny' },
  category: { id: 'pokemon', name: 'Pokémon' },
  album: { id: 'album-1', title: 'Espada & Escudo' },
  condition: { id: 'nm', name: 'Near Mint' },
  seller: { id: 'vendedor-1', username: 'rodrigo_slabs' },
};

interface PageQuery {
  page: number;
  pageSize: number;
}

function pageOf<T>(items: T[], total: number) {
  return (query: PageQuery): Promise<Paginated<T>> =>
    Promise.resolve({
      items: items.slice(0, query.pageSize),
      meta: buildPaginationMeta(query, total),
    });
}

function setup() {
  const calls: Record<string, unknown[]> = { listings: [], cards: [], users: [] };
  const record =
    <T>(name: string, read: (query: PageQuery) => Promise<T>) =>
    (query: PageQuery) => {
      calls[name]?.push(query);
      return read(query);
    };
  const user = { id: 'u', username: 'charizard_king', avatarUrl: null, salesCount: 312 };
  const group = {
    id: 'g',
    name: 'Clube do Charizard',
    membersCount: 1120,
    accessType: 'OPEN' as const,
  };
  const album = { id: 'a', title: 'Destinos Brilhantes', category: null, totalCards: 198 };
  const readers: SearchReaders = {
    listings: {
      list: record('listings', pageOf([LISTING, LISTING, LISTING, LISTING, LISTING], 9)),
    },
    cards: { search: record('cards', pageOf([], 842)) },
    users: { search: record('users', pageOf([user, user, user], 36)) },
    groups: { search: pageOf([group, group, group], 12) },
    albums: { search: pageOf([album, album, album], 5) },
  };
  return { service: new SearchService(readers), calls };
}

describe('SearchService.summary', () => {
  it('CA1: a aba Tudo traz 4 anúncios, 2 usuários, 2 grupos e 2 álbuns, com as contagens das abas', async () => {
    const { service } = setup();

    const summary = await service.summary({ q: 'charizard' });

    expect(summary.listings).toHaveLength(4);
    expect([summary.users, summary.groups, summary.albums].map((items) => items.length)).toEqual([
      2, 2, 2,
    ]);
    expect(summary.counts).toEqual({ cards: 842, users: 36, groups: 12, albums: 5 });
  });

  it('L16 e L17: os anúncios são os mais recentes, e as cartas contam o catálogo', async () => {
    const { service, calls } = setup();

    await service.summary({ q: 'charizard' });

    expect(calls.listings).toEqual([{ q: 'charizard', page: 1, pageSize: 4, sort: '-createdAt' }]);
    expect(calls.cards).toEqual([{ q: 'charizard', page: 1, pageSize: 1 }]);
  });
});

describe('SearchService.searchTab e searchCards', () => {
  it('L10: a aba de um grupo repassa a página ao leitor dele', async () => {
    const { service, calls } = setup();

    const page = await service.searchTab('users', { q: 'char', page: 2, pageSize: 8 });

    expect(calls.users).toEqual([{ q: 'char', page: 2, pageSize: 8 }]);
    expect(page.meta).toEqual({ page: 2, pageSize: 8, total: 36, totalPages: 5 });
  });

  it('a aba Cartas usa a pesquisa do catálogo', async () => {
    const { service, calls } = setup();

    await service.searchCards({ q: 'messi', page: 1, pageSize: 8 });

    expect(calls.cards).toEqual([{ q: 'messi', page: 1, pageSize: 8 }]);
  });
});
