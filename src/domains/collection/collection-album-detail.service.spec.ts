import { describe, expect, it } from 'vitest';

import { CollectionAlbumNotFoundError } from './collection.errors';
import type {
  AlbumCardRow,
  AlbumCardsFilter,
  AlbumCardsPageQuery,
  CollectionAlbumDetailRepository,
  AlbumScope,
  CollectionAlbumRecord,
} from './collection-album-detail.repository';
import { CollectionAlbumDetailService } from './collection-album-detail.service';

const NOW = new Date('2026-12-01T15:00:00Z');
const ELISA = 'elisa';

const COPA: CollectionAlbumRecord = {
  collectionId: 'colecao-elisa',
  albumId: 'copa',
  title: 'Copa do Mundo 2026',
  publisher: 'Panini',
  coverUrl: 'https://cdn/copa.png',
  totalCards: 54,
  category: { id: 'futebol', name: 'Futebol' },
};

const card = (overrides: Partial<AlbumCardRow>): AlbumCardRow => ({
  cardId: 'courtois',
  number: '01',
  name: 'Thibaut Courtois',
  description: 'Bélgica • Goleiro (GK)',
  variant: 'BASE FOIL',
  frontImageUrl: null,
  status: 'OWNED',
  quantity: 1,
  averageCents: 38000,
  ...overrides,
});

interface PageCall {
  scope: AlbumScope;
  filter: AlbumCardsFilter;
  page: AlbumCardsPageQuery;
}

function serviceWith(rows: AlbumCardRow[], total = rows.length) {
  const pageCalls: PageCall[] = [];
  const albums: CollectionAlbumDetailRepository = {
    findAlbum: (userId, albumId) =>
      Promise.resolve(userId === ELISA && albumId === COPA.albumId ? COPA : null),
    countByStatus: (scope) =>
      Promise.resolve(
        scope.collectionId === COPA.collectionId
          ? { all: 54, owned: 44, missing: 10, duplicateCards: 7 }
          : { all: 0, owned: 0, missing: 0, duplicateCards: 0 },
      ),
    findCollectionAlbums: (collectionId) =>
      Promise.resolve(
        collectionId === COPA.collectionId
          ? [
              { albumId: 'copa', title: 'Copa do Mundo 2026' },
              { albumId: 'destinos', title: 'Destinos Brilhantes' },
            ]
          : [],
      ),
    findCardsPage: (scope, filter, page) => {
      pageCalls.push({ scope, filter, page });
      return Promise.resolve({ rows, total });
    },
  };
  return { service: new CollectionAlbumDetailService({ albums, now: () => NOW }), pageCalls };
}

describe('CollectionAlbumDetailService.getAlbum', () => {
  it('CA1: devolve o cabeçalho, as contagens das abas e os álbuns da coleção para o seletor', async () => {
    const { service } = serviceWith([]);

    const detail = await service.getAlbum(ELISA, 'copa');

    expect(detail).toEqual({
      albumId: 'copa',
      title: 'Copa do Mundo 2026',
      publisher: 'Panini',
      coverUrl: 'https://cdn/copa.png',
      totalCards: 54,
      category: { id: 'futebol', name: 'Futebol' },
      counts: { all: 54, owned: 44, missing: 10, duplicateCards: 7 },
      collectionAlbums: [
        { albumId: 'copa', title: 'Copa do Mundo 2026' },
        { albumId: 'destinos', title: 'Destinos Brilhantes' },
      ],
    });
  });

  it('CA9: álbum fora da coleção do cliente responde COLLECTION_ALBUM_NOT_FOUND', async () => {
    const { service } = serviceWith([]);

    await expect(service.getAlbum('bruno', 'copa')).rejects.toBeInstanceOf(
      CollectionAlbumNotFoundError,
    );
    await expect(service.getAlbum(ELISA, 'pokemon-base-set')).rejects.toMatchObject({
      statusCode: 404,
      code: 'COLLECTION_ALBUM_NOT_FOUND',
    });
  });
});

describe('CollectionAlbumDetailService.listCards', () => {
  it('CA1: lista as cartas com o status do cliente e o preço médio em reais', async () => {
    const neymar = card({
      cardId: 'neymar',
      status: 'DUPLICATE',
      quantity: 3,
      averageCents: 189050,
    });
    const { service } = serviceWith([card({}), neymar]);

    const { items } = await service.listCards(ELISA, 'copa', { page: 1, pageSize: 24 });

    expect(items).toEqual([
      expect.objectContaining({ cardId: 'courtois', status: 'OWNED', averagePrice: '380.00' }),
      expect.objectContaining({ cardId: 'neymar', quantity: 3, averagePrice: '1890.50' }),
    ]);
    expect(items[0]).not.toHaveProperty('averageCents');
  });

  it('R9: carta sem venda nos últimos 30 dias vem sem preço médio', async () => {
    const { service } = serviceWith([card({ status: 'MISSING', quantity: 0, averageCents: null })]);

    const { items } = await service.listCards(ELISA, 'copa', { page: 1, pageSize: 24 });

    expect(items[0]).toMatchObject({ status: 'MISSING', quantity: 0, averagePrice: null });
  });

  it('CA11: pede a página certa da aba, com a janela de preço de 30 dias, e monta a paginação', async () => {
    const { service, pageCalls } = serviceWith([card({})], 54);

    const { meta } = await service.listCards(ELISA, 'copa', {
      page: 2,
      pageSize: 24,
      status: 'MISSING',
    });

    expect(pageCalls).toEqual([
      {
        scope: { collectionId: 'colecao-elisa', albumId: 'copa' },
        filter: { status: 'MISSING', categoryId: undefined },
        page: {
          skip: 24,
          take: 24,
          priceWindow: { from: new Date('2026-11-01T15:00:00Z'), to: NOW },
        },
      },
    ]);
    expect(meta).toEqual({ page: 2, pageSize: 24, total: 54, totalPages: 3 });
  });

  it('CCD034 R4: repassa a seleção escolhida junto com a aba', async () => {
    const { service, pageCalls } = serviceWith([card({})]);

    await service.listCards(ELISA, 'copa', { page: 1, pageSize: 24, categoryId: 'brasil' });

    expect(pageCalls.map(({ filter }) => filter)).toEqual([
      { status: undefined, categoryId: 'brasil' },
    ]);
  });

  it('CCD037 R4: repassa os elementos da carta junto com a aba e a seleção', async () => {
    const { service, pageCalls } = serviceWith([card({})]);

    await service.listCards(ELISA, 'copa', {
      page: 1,
      pageSize: 24,
      status: 'OWNED',
      categoryId: 'brasil',
      q: 'mess',
      number: '10',
      rarityId: 'rara',
      languageId: 'pt',
    });

    expect(pageCalls[0]?.filter).toEqual({
      status: 'OWNED',
      categoryId: 'brasil',
      q: 'mess',
      number: '10',
      rarityId: 'rara',
      languageId: 'pt',
    });
  });

  it('CA5: álbum sem cartas publicadas devolve a lista vazia', async () => {
    const { service } = serviceWith([]);

    const result = await service.listCards(ELISA, 'copa', { page: 1, pageSize: 24 });

    expect(result).toEqual({ items: [], meta: { page: 1, pageSize: 24, total: 0, totalPages: 0 } });
  });

  it('CA9: não lista as cartas de um álbum fora da coleção', async () => {
    const { service, pageCalls } = serviceWith([card({})]);

    await expect(service.listCards('bruno', 'copa', { page: 1, pageSize: 24 })).rejects.toThrow(
      CollectionAlbumNotFoundError,
    );
    expect(pageCalls).toHaveLength(0);
  });
});
