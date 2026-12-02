import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import type { CollectionCardsRepository, PricedCardRow } from './collection-cards.repository';
import type {
  AlbumCategoryOption,
  CollectionCategoriesRepository,
} from './collection-categories.repository';
import type { CollectionPrices } from './collection-prices';
import type { ActiveAlbum, AlbumMarks, CollectionRepository } from './collection.repository';
import { CollectionAlbumNotFoundError } from './collection.errors';
import { CollectionService } from './collection.service';
import { listCollectionCardsQuerySchema } from './collection.validator';

const NOW = new Date('2026-11-25T15:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;

function activeAlbum(albumId: string, totalCards: number, extra: Partial<ActiveAlbum> = {}) {
  return {
    albumId,
    isFavorite: false,
    createdAt: NOW,
    album: { title: `Álbum ${albumId}`, coverUrl: null, totalCards },
    ...extra,
  } satisfies ActiveAlbum;
}

function marks(
  albumId: string,
  [owned, extraCopies]: [number, number],
  minutesAgo = 0,
): AlbumMarks {
  return {
    albumId,
    owned,
    extraCopies,
    lastMarkedAt: new Date(NOW.getTime() - minutesAgo * 60000),
  };
}

const FRAME_ALBUMS = [
  activeAlbum('copa', 54, { isFavorite: true }),
  activeAlbum('destinos', 73),
  activeAlbum('vintage', 60),
  activeAlbum('classico', 77),
];
const FRAME_MARKS = [
  marks('copa', [44, 7], 30),
  marks('destinos', [50, 7], 10),
  marks('vintage', [42, 7], 20),
  marks('classico', [48, 7], 40),
];

const COUNTS = { all: 10, owned: 8, missing: 2, duplicateCards: 1 };
const OWNED_MARKED_AT = [3, 3, 3, 10].map((days) => new Date(NOW.getTime() - days * DAY));

const ownedSince = (_collectionId: string, since: Date) =>
  Promise.resolve(OWNED_MARKED_AT.filter((markedAt) => markedAt >= since).length);

const SELECTIONS: AlbumCategoryOption[] = [
  { id: 'brasil', name: 'Brasil', parentCategoryId: 'copa', ownedCount: 12 },
  { id: 'argentina', name: 'Argentina', parentCategoryId: 'copa', ownedCount: 0 },
];

let collections: {
  findOrCreateByUserId: Mock<CollectionRepository['findOrCreateByUserId']>;
  findActiveIdByUserId: Mock<CollectionRepository['findActiveIdByUserId']>;
  findActiveAlbums: Mock<CollectionRepository['findActiveAlbums']>;
  countMarksByAlbum: Mock<CollectionRepository['countMarksByAlbum']>;
  findOwnedCardIds: Mock<CollectionRepository['findOwnedCardIds']>;
  countOwnedSince: Mock<CollectionRepository['countOwnedSince']>;
};
let prices: {
  averagePrices: Mock<CollectionPrices['averagePrices']>;
  averagePricesByAlbum: Mock<CollectionPrices['averagePricesByAlbum']>;
};
let cards: {
  findPage: Mock<CollectionCardsRepository['findPage']>;
  countByStatus: Mock<CollectionCardsRepository['countByStatus']>;
  listCategories: Mock<CollectionCardsRepository['listCategories']>;
  findCardIdsInCollections: Mock<CollectionCardsRepository['findCardIdsInCollections']>;
};
let categories: {
  isAlbumInCollection: Mock<CollectionCategoriesRepository['isAlbumInCollection']>;
  listAlbumOptions: Mock<CollectionCategoriesRepository['listAlbumOptions']>;
};
let service: CollectionService;

function pricesBy(current: Record<string, number>, previous: Record<string, number>) {
  prices.averagePrices.mockImplementation((_ids, range) =>
    Promise.resolve(new Map(Object.entries(range.to < NOW ? previous : current))),
  );
}

beforeEach(() => {
  collections = {
    findOrCreateByUserId: vi.fn<CollectionRepository['findOrCreateByUserId']>().mockResolvedValue({
      id: 'colecao-1',
      owner: { name: '  Daniel Andrade ', createdAt: new Date('2026-10-01T02:00:00.000Z') },
    }),
    findActiveIdByUserId: vi
      .fn<CollectionRepository['findActiveIdByUserId']>()
      .mockResolvedValue('colecao-1'),
    findActiveAlbums: vi
      .fn<CollectionRepository['findActiveAlbums']>()
      .mockResolvedValue(FRAME_ALBUMS),
    countMarksByAlbum: vi
      .fn<CollectionRepository['countMarksByAlbum']>()
      .mockResolvedValue(FRAME_MARKS),
    findOwnedCardIds: vi.fn<CollectionRepository['findOwnedCardIds']>().mockResolvedValue([]),
    countOwnedSince: vi
      .fn<CollectionRepository['countOwnedSince']>()
      .mockImplementation(ownedSince),
  };
  prices = {
    averagePrices: vi.fn<CollectionPrices['averagePrices']>().mockResolvedValue(new Map()),
    averagePricesByAlbum: vi
      .fn<CollectionPrices['averagePricesByAlbum']>()
      .mockResolvedValue(new Map()),
  };
  cards = {
    findPage: vi
      .fn<CollectionCardsRepository['findPage']>()
      .mockResolvedValue({ rows: [], total: 0 }),
    countByStatus: vi.fn<CollectionCardsRepository['countByStatus']>().mockResolvedValue(COUNTS),
    listCategories: vi
      .fn<CollectionCardsRepository['listCategories']>()
      .mockResolvedValue([{ id: 'pokemon', name: 'Pokémon' }]),
    findCardIdsInCollections: vi
      .fn<CollectionCardsRepository['findCardIdsInCollections']>()
      .mockResolvedValue(['c1']),
  };
  categories = {
    isAlbumInCollection: vi
      .fn<CollectionCategoriesRepository['isAlbumInCollection']>()
      .mockResolvedValue(true),
    listAlbumOptions: vi
      .fn<CollectionCategoriesRepository['listAlbumOptions']>()
      .mockResolvedValue(SELECTIONS),
  };
  service = new CollectionService({ collections, cards, categories, prices, now: () => NOW });
});

describe('CollectionService.getSummary', () => {
  it('CA1: soma os álbuns ativos do frame e a média das porcentagens das cartas marcadas', async () => {
    const summary = await service.getSummary('usuario-1');

    expect(collections.findOrCreateByUserId).toHaveBeenCalledWith('usuario-1');
    expect(collections.findActiveAlbums).toHaveBeenCalledWith('colecao-1');
    expect(summary).toMatchObject({
      activeAlbums: 4,
      averageProgress: 70.58,
      cards: { total: 264, owned: 184, missing: 80, extraCopies: 28 },
    });
  });

  it('CCD008 CA10: conta as possuídas marcadas nos últimos 7 dias, sem as de 10 dias atrás', async () => {
    const summary = await service.getSummary('usuario-1');

    expect(summary.ownedLast7Days).toBe(3);
  });

  it('R13: saudação com o primeiro nome e a data de cadastro no horário de Brasília', async () => {
    const { collector } = await service.getSummary('usuario-1');

    expect(collector).toEqual({ firstName: 'Daniel', memberSince: '2026-09-30' });
  });

  it('CA2: o álbum removido não vem do repository e sai da contagem', async () => {
    collections.findActiveAlbums.mockResolvedValue(FRAME_ALBUMS.slice(1));
    collections.countMarksByAlbum.mockResolvedValue(FRAME_MARKS.slice(1));

    const summary = await service.getSummary('usuario-1');

    expect(summary.activeAlbums).toBe(3);
    expect(summary.cards).toEqual({ total: 210, owned: 140, missing: 70, extraCopies: 21 });
  });

  it('R4: faltantes nunca ficam negativas e a porcentagem não passa de 100', async () => {
    collections.findActiveAlbums.mockResolvedValue([activeAlbum('copa', 2)]);
    collections.countMarksByAlbum.mockResolvedValue([marks('copa', [5, 0])]);

    const summary = await service.getSummary('usuario-1');

    expect(summary.cards.missing).toBe(0);
    expect(summary.averageProgress).toBe(100);
    expect(summary.featuredAlbum?.progressPercentage).toBe(100);
  });

  it('CCD014 R9: marcar mais uma carta sobe a porcentagem do destaque e a média', async () => {
    const before = await service.getSummary('usuario-1');
    collections.countMarksByAlbum.mockResolvedValue([
      marks('copa', [45, 7]),
      ...FRAME_MARKS.slice(1),
    ]);

    const after = await service.getSummary('usuario-1');

    expect([before.featuredAlbum?.progressPercentage, before.averageProgress]).toEqual([
      81.48, 70.58,
    ]);
    expect([after.featuredAlbum?.progressPercentage, after.averageProgress]).toEqual([
      83.33, 71.04,
    ]);
  });

  it('CCD014 R9: álbum sem carta marcada entra na média com 0', async () => {
    collections.findActiveAlbums.mockResolvedValue([
      activeAlbum('copa', 54),
      activeAlbum('novo', 10),
    ]);
    collections.countMarksByAlbum.mockResolvedValue([marks('copa', [44, 0])]);

    expect((await service.getSummary('usuario-1')).averageProgress).toBe(40.74);
  });

  it('CCD014 R9: álbum com total 0 tem porcentagem 0, sem dividir por zero', async () => {
    collections.findActiveAlbums.mockResolvedValue([activeAlbum('vazio', 0)]);
    collections.countMarksByAlbum.mockResolvedValue([marks('vazio', [3, 0])]);

    const summary = await service.getSummary('usuario-1');

    expect(summary.averageProgress).toBe(0);
    expect(summary.featuredAlbum).toMatchObject({
      ownedCards: 3,
      totalCards: 0,
      progressPercentage: 0,
    });
  });

  it('R12: o favorito é o álbum em destaque, com a porcentagem das cartas possuídas dele', async () => {
    const { featuredAlbum } = await service.getSummary('usuario-1');

    expect(featuredAlbum).toEqual({
      albumId: 'copa',
      title: 'Álbum copa',
      coverUrl: null,
      ownedCards: 44,
      totalCards: 54,
      progressPercentage: 81.48,
    });
  });

  it('CA9: sem favorito, o destaque é o último álbum em que o cliente marcou carta', async () => {
    collections.findActiveAlbums.mockResolvedValue(
      FRAME_ALBUMS.map((a) => ({ ...a, isFavorite: false })),
    );

    expect((await service.getSummary('usuario-1')).featuredAlbum?.albumId).toBe('destinos');
  });

  it('R12: sem favorito nem marcação, o destaque é o último álbum adicionado', async () => {
    collections.findActiveAlbums.mockResolvedValue([
      activeAlbum('novo', 10),
      activeAlbum('velho', 5),
    ]);
    collections.countMarksByAlbum.mockResolvedValue([]);

    const { featuredAlbum } = await service.getSummary('usuario-1');

    expect(featuredAlbum).toMatchObject({
      albumId: 'novo',
      ownedCards: 0,
      totalCards: 10,
      progressPercentage: 0,
    });
  });

  it('CA5: coleção nova vem zerada, sem destaque e sem consultar preços', async () => {
    collections.findActiveAlbums.mockResolvedValue([]);
    collections.countMarksByAlbum.mockResolvedValue([]);

    const summary = await service.getSummary('usuario-1');

    expect(summary).toMatchObject({
      activeAlbums: 0,
      averageProgress: 0,
      cards: { total: 0, owned: 0, missing: 0, extraCopies: 0 },
      estimatedValue: { amount: '0.00', variationPercent: null },
      featuredAlbum: null,
    });
    expect(prices.averagePrices).not.toHaveBeenCalled();
  });
});

describe('CollectionService.getSummary — valor estimado', () => {
  beforeEach(() =>
    collections.findOwnedCardIds.mockResolvedValue(['pikachu', 'charizard', 'mewtwo']),
  );

  it('CA3: soma o preço médio de cada carta possuída e compara com 30 a 60 dias atrás', async () => {
    pricesBy({ pikachu: 18000, charizard: 5050 }, { pikachu: 15000, charizard: 5160 });

    const { estimatedValue } = await service.getSummary('usuario-1');

    expect(estimatedValue).toEqual({ amount: '230.50', variationPercent: 14.3 });
  });

  it('L5: consulta as janelas dos últimos 30 dias e de 30 a 60 dias atrás', async () => {
    await service.getSummary('usuario-1');

    expect(prices.averagePrices.mock.calls).toEqual([
      [['pikachu', 'charizard', 'mewtwo'], { from: new Date(NOW.getTime() - 30 * DAY), to: NOW }],
      [
        ['pikachu', 'charizard', 'mewtwo'],
        { from: new Date(NOW.getTime() - 60 * DAY), to: new Date(NOW.getTime() - 30 * DAY) },
      ],
    ]);
  });

  it('L5: sem preço anterior, a variação vem null', async () => {
    pricesBy({ pikachu: 1999 }, {});

    expect((await service.getSummary('usuario-1')).estimatedValue).toEqual({
      amount: '19.99',
      variationPercent: null,
    });
  });

  it('L5: sem price_history, o valor fica zerado e a variação null', async () => {
    expect((await service.getSummary('usuario-1')).estimatedValue).toEqual({
      amount: '0.00',
      variationPercent: null,
    });
  });

  it('L5: valor que cai mostra variação negativa', async () => {
    pricesBy({ pikachu: 9000 }, { pikachu: 12000 });

    expect((await service.getSummary('usuario-1')).estimatedValue.variationPercent).toBe(-25);
  });
});

function pricedRow(
  cardId: string,
  status: PricedCardRow['status'],
  [averageCents, lowestListingCents]: [number | null, number | null],
): PricedCardRow {
  return {
    cardId,
    name: `Carta ${cardId}`,
    frontImageUrl: null,
    album: { id: 'destinos', title: 'Destinos Brilhantes' },
    category: { id: 'pokemon', name: 'Pokémon' },
    status,
    quantity: status === 'MISSING' ? 0 : 2,
    averageCents,
    lowestListingCents,
  };
}

const PAGE = [
  pricedRow('c7', 'DUPLICATE', [18000, null]),
  pricedRow('c8', 'MISSING', [9999, 5000]),
  pricedRow('c10', 'OWNED', [null, null]),
];

const query = (page = 1) => listCollectionCardsQuerySchema.parse({ page: String(page) });

describe('CollectionService.listCards', () => {
  beforeEach(() => {
    cards.findPage.mockResolvedValue({ rows: PAGE, total: 10 });
  });

  it('CA4: devolve a página na ordem do repository, com os preços em reais', async () => {
    const { items } = await service.listCards('usuario-1', query());

    expect(items.map(({ cardId }) => cardId)).toEqual(['c7', 'c8', 'c10']);
    expect(items[0]).toEqual({
      cardId: 'c7',
      name: 'Carta c7',
      frontImageUrl: null,
      album: { id: 'destinos', title: 'Destinos Brilhantes' },
      category: { id: 'pokemon', name: 'Pokémon' },
      status: 'DUPLICATE',
      quantity: 2,
      averagePrice: '180.00',
      lowestListingPrice: null,
    });
  });

  it('CA4: a faltante traz o menor anúncio; sem preço nem anúncio, os dois vêm null', async () => {
    const { items } = await service.listCards('usuario-1', query());

    expect(items[1]).toMatchObject({ averagePrice: '99.99', lowestListingPrice: '50.00' });
    expect(items[2]).toMatchObject({ averagePrice: null, lowestListingPrice: null });
  });

  it('L6: pede ao banco a página, a aba e o preço dos últimos 30 dias', async () => {
    await service.listCards('usuario-1', {
      ...query(2),
      status: 'MISSING',
      q: 'pika',
      categoryId: 'pokemon',
    });

    expect(cards.findPage).toHaveBeenCalledWith(
      'colecao-1',
      { status: 'MISSING', q: 'pika', categoryId: 'pokemon' },
      { skip: 8, take: 8, priceWindow: { from: new Date(NOW.getTime() - 30 * DAY), to: NOW } },
    );
  });

  it('R8: a paginação usa o total do banco, com as abas e as categorias', async () => {
    const { meta } = await service.listCards('usuario-1', query(2));

    expect(meta).toEqual({
      page: 2,
      pageSize: 8,
      total: 10,
      totalPages: 2,
      counts: COUNTS,
      categories: [{ id: 'pokemon', name: 'Pokémon' }],
    });
  });

  it('CA5: coleção vazia vem sem cartas e não consulta o preço médio à parte', async () => {
    cards.findPage.mockResolvedValue({ rows: [], total: 0 });

    const { items, meta } = await service.listCards('usuario-1', query());

    expect([items, meta.total]).toEqual([[], 0]);
    expect(prices.averagePrices).not.toHaveBeenCalled();
  });
});

describe('CollectionService.listAlbumCategories', () => {
  it('R7: devolve as seleções do álbum da coleção do próprio cliente', async () => {
    await expect(service.listAlbumCategories('usuario-1', 'album-1')).resolves.toEqual(SELECTIONS);
    expect(categories.listAlbumOptions).toHaveBeenCalledWith({
      collectionId: 'colecao-1',
      albumId: 'album-1',
    });
  });

  it('R1: álbum fora da coleção responde ALBUM_NOT_FOUND sem listar opções', async () => {
    categories.isAlbumInCollection.mockResolvedValue(false);

    await expect(service.listAlbumCategories('usuario-1', 'album-2')).rejects.toThrow(
      CollectionAlbumNotFoundError,
    );
    expect(categories.listAlbumOptions).not.toHaveBeenCalled();
  });
});

describe('CollectionService.cardIdsInCollections', () => {
  it('CCD061: informa ao catálogo as cartas marcadas em coleções', async () => {
    await expect(service.cardIdsInCollections(['c1', 'c2'])).resolves.toEqual(['c1']);
    expect(cards.findCardIdsInCollections).toHaveBeenCalledWith(['c1', 'c2']);
  });
});

describe('CollectionService.progressByAlbums', () => {
  it('CCD055: devolve possuídas, total e porcentagem só dos álbuns pedidos que estão na coleção', async () => {
    const progress = await service.progressByAlbums('usuario-1', ['copa', 'classico', 'fora']);

    expect(collections.findActiveIdByUserId).toHaveBeenCalledWith('usuario-1');
    expect(Object.fromEntries(progress)).toEqual({
      copa: { ownedCards: 44, totalCards: 54, percentage: 81.48 },
      classico: { ownedCards: 48, totalCards: 77, percentage: 62.34 },
    });
  });

  it('CCD055: álbum da coleção sem carta marcada tem zero possuídas e 0%', async () => {
    collections.countMarksByAlbum.mockResolvedValue([]);

    const progress = await service.progressByAlbums('usuario-1', ['vintage']);

    expect(progress.get('vintage')).toEqual({ ownedCards: 0, totalCards: 60, percentage: 0 });
  });

  it('CCD055: a porcentagem acompanha a carta marcada, com 2 casas', async () => {
    collections.countMarksByAlbum.mockResolvedValue([marks('vintage', [2, 0])]);
    const before = await service.progressByAlbums('usuario-1', ['vintage']);
    collections.countMarksByAlbum.mockResolvedValue([marks('vintage', [3, 0])]);

    const after = await service.progressByAlbums('usuario-1', ['vintage']);

    expect(before.get('vintage')).toEqual({ ownedCards: 2, totalCards: 60, percentage: 3.33 });
    expect(after.get('vintage')).toEqual({ ownedCards: 3, totalCards: 60, percentage: 5 });
  });

  it('CCD055: álbum com total 0 tem 0% e nunca passa de 100', async () => {
    collections.findActiveAlbums.mockResolvedValue([
      activeAlbum('vazio', 0),
      activeAlbum('copa', 2),
    ]);
    collections.countMarksByAlbum.mockResolvedValue([
      marks('vazio', [1, 0]),
      marks('copa', [5, 0]),
    ]);

    const progress = await service.progressByAlbums('usuario-1', ['vazio', 'copa']);

    expect(Object.fromEntries(progress)).toEqual({
      vazio: { ownedCards: 1, totalCards: 0, percentage: 0 },
      copa: { ownedCards: 5, totalCards: 2, percentage: 100 },
    });
  });

  it('CCD055: sem coleção ativa, nenhum álbum tem progresso e a coleção não é criada', async () => {
    collections.findActiveIdByUserId.mockResolvedValue(null);

    const progress = await service.progressByAlbums('usuario-1', ['copa']);

    expect(progress.size).toBe(0);
    expect(collections.findOrCreateByUserId).not.toHaveBeenCalled();
    expect(collections.findActiveAlbums).not.toHaveBeenCalled();
  });

  it('CCD055: sem álbuns pedidos, não consulta a coleção', async () => {
    const progress = await service.progressByAlbums('usuario-1', []);

    expect(progress.size).toBe(0);
    expect(collections.findActiveIdByUserId).not.toHaveBeenCalled();
  });
});
