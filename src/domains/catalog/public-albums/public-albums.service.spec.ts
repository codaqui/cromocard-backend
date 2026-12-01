import { describe, expect, it } from 'vitest';

import type { CategoryRootsReader } from '@/domains/catalog/category-roots.service';

import type { AlbumSearchRecord, PublicAlbumsRepository } from './public-albums.repository';
import { PublicAlbumsService } from './public-albums.service';

const POKEMON = { id: 'pokemon', name: 'Pokémon' };

const album = (overrides: Partial<AlbumSearchRecord> = {}): AlbumSearchRecord => ({
  id: 'album-1',
  title: 'Destinos Brilhantes',
  categoryId: 'pokemon-tcg',
  _count: { cards: 198 },
  ...overrides,
});

function serviceWith(items: AlbumSearchRecord[]) {
  const asked: string[][] = [];
  const repository: PublicAlbumsRepository = {
    findPage: () => Promise.resolve({ items, total: items.length }),
  };
  const roots: CategoryRootsReader = {
    rootsOf: (ids) => {
      asked.push(ids);
      return Promise.resolve(new Map([['pokemon-tcg', POKEMON]]));
    },
  };
  return { service: new PublicAlbumsService(repository, roots), asked };
}

describe('PublicAlbumsService.search', () => {
  it('R11: devolve título, categoria raiz e o total de cartas publicadas', async () => {
    const { service } = serviceWith([album()]);

    const { items, meta } = await service.search({ q: 'destinos', page: 1, pageSize: 2 });

    expect(items).toEqual([
      { id: 'album-1', title: 'Destinos Brilhantes', category: POKEMON, totalCards: 198 },
    ]);
    expect(meta.total).toBe(1);
  });

  it('álbum sem categoria vem com a categoria nula e não é consultado', async () => {
    const { service, asked } = serviceWith([album({ categoryId: null })]);

    const [found] = (await service.search({ q: 'destinos', page: 1, pageSize: 2 })).items;

    expect(found?.category).toBeNull();
    expect(asked).toEqual([[]]);
  });
});
