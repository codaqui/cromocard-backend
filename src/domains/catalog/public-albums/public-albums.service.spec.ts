import { describe, expect, it } from 'vitest';

import { AlbumNotFoundError } from '@/domains/catalog/catalog.errors';
import type { CategoryRootsReader } from '@/domains/catalog/category-roots.service';

import type {
  AlbumCard,
  AlbumDetailRecord,
  PublicAlbumsRepository,
} from './public-albums.repository';
import { PublicAlbumsService } from './public-albums.service';

const POKEMON = { id: 'pokemon', name: 'Pokémon' };

const album = (overrides: Partial<AlbumDetailRecord> = {}): AlbumDetailRecord => ({
  id: 'album-1',
  title: 'Destinos Brilhantes',
  categoryId: 'pokemon-tcg',
  description: 'Coleção Pokémon TCG lançada em 2026.',
  coverUrl: 'https://cdn/capa.png',
  year: 2026,
  _count: { cards: 198 },
  ...overrides,
});

const CHARIZARD: AlbumCard = {
  id: 'carta-1',
  number: '001',
  name: 'Charizard VMAX Shiny',
  frontImageUrl: null,
};

function serviceWith(albums: AlbumDetailRecord[]) {
  const asked: string[][] = [];
  const cardQueries: unknown[] = [];
  const repository: PublicAlbumsRepository = {
    findPage: () => Promise.resolve({ items: albums, total: albums.length }),
    findOptions: () =>
      Promise.resolve({ items: [{ id: 'album-1', title: 'Destinos Brilhantes' }], total: 1 }),
    findById: (id) => Promise.resolve(albums.find((found) => found.id === id) ?? null),
    findCards: (albumId, query) => {
      cardQueries.push([albumId, query]);
      return Promise.resolve({ items: [CHARIZARD], total: 198 });
    },
  };
  const roots: CategoryRootsReader = {
    rootsOf: (ids) => {
      asked.push(ids);
      return Promise.resolve(new Map([['pokemon-tcg', POKEMON]]));
    },
  };
  return { service: new PublicAlbumsService(repository, roots), asked, cardQueries };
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

describe('PublicAlbumsService.listOptions', () => {
  it('R5 da CCD024: lista os álbuns para o filtro Coleção', async () => {
    const { service } = serviceWith([]);

    const { items, meta } = await service.listOptions({ page: 1, pageSize: 100 });

    expect(items).toEqual([{ id: 'album-1', title: 'Destinos Brilhantes' }]);
    expect(meta.total).toBe(1);
  });
});

describe('PublicAlbumsService.getById', () => {
  it('CA5: monta capa, descrição, ano, total de cartas e a categoria raiz', async () => {
    const { service } = serviceWith([album()]);

    expect(await service.getById('album-1')).toEqual({
      id: 'album-1',
      title: 'Destinos Brilhantes',
      description: 'Coleção Pokémon TCG lançada em 2026.',
      coverUrl: 'https://cdn/capa.png',
      year: 2026,
      totalCards: 198,
      category: POKEMON,
    });
  });

  it('R12: álbum inexistente, excluído ou inativo responde ALBUM_NOT_FOUND', async () => {
    await expect(serviceWith([]).service.getById('album-1')).rejects.toBeInstanceOf(
      AlbumNotFoundError,
    );
  });
});

describe('PublicAlbumsService.listCards', () => {
  it('L9: busca no álbum e devolve 8 cartas por vez', async () => {
    const { service, cardQueries } = serviceWith([album()]);

    const { items, meta } = await service.listCards('album-1', {
      q: 'chari',
      page: 1,
      pageSize: 8,
    });

    expect(items).toEqual([CHARIZARD]);
    expect(meta).toEqual({ page: 1, pageSize: 8, total: 198, totalPages: 25 });
    expect(cardQueries).toEqual([['album-1', { q: 'chari', page: 1, pageSize: 8 }]]);
  });

  it('R12: as cartas de um álbum que não abre respondem ALBUM_NOT_FOUND', async () => {
    const { service, cardQueries } = serviceWith([]);

    await expect(service.listCards('album-1', { page: 1, pageSize: 8 })).rejects.toBeInstanceOf(
      AlbumNotFoundError,
    );
    expect(cardQueries).toEqual([]);
  });
});
