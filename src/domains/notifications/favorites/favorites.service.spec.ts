import { describe, expect, it } from 'vitest';

import type { AlbumProgress, AlbumProgressReader } from '@/domains/collection/collection.contract';
import type { CardPricesReader } from '@/domains/marketplace/listings/listings.contract';

import { FavoriteAlbumsLister, FavoriteCardsLister } from './favorite-listers';
import type { FavoriteTargetKey } from './favorite-targets';
import type {
  FavoriteAlbumsPages,
  FavoriteCardsPages,
  FavoritesPageQuery,
  FavoritesRepository,
} from './favorites.repository';
import { FavoritesService } from './favorites.service';
import type {
  FavoriteAlbumItem,
  FavoriteAlbumRecord,
  FavoriteCardItem,
  FavoriteCardRecord,
  FavoriteRef,
} from './favorites.types';
import { listFavoritesQuerySchema } from './favorites.validator';

const USER = 'ana';
const OTHER = 'bruno';

interface Row {
  userId: string;
  target: FavoriteTargetKey;
  targetId: string;
  createdAt: number;
  deletedAt: number | null;
}

type Catalog = Record<FavoriteTargetKey, Record<string, { name: string; available: boolean }>>;

class InMemoryFavorites implements FavoritesRepository, FavoriteCardsPages, FavoriteAlbumsPages {
  rows: Row[] = [];
  private clock = 0;

  constructor(private readonly catalog: Catalog) {}

  isTargetAvailable({ target, id }: FavoriteRef) {
    return Promise.resolve(this.catalog[target][id]?.available ?? false);
  }

  isFavorited(userId: string, ref: FavoriteRef) {
    return Promise.resolve(this.activeFor(userId, ref).length > 0);
  }

  add(userId: string, ref: FavoriteRef) {
    const row = { userId, target: ref.target, targetId: ref.id, createdAt: ++this.clock };
    if (this.activeFor(userId, ref).length === 0) this.rows.push({ ...row, deletedAt: null });
    return Promise.resolve();
  }

  remove(userId: string, ref: FavoriteRef) {
    this.activeFor(userId, ref).forEach((row) => Object.assign(row, { deletedAt: ++this.clock }));
    return Promise.resolve();
  }

  findCardsPage(userId: string, query: FavoritesPageQuery) {
    const { rows, total } = this.matches(userId, 'cards', query);
    return Promise.resolve({ items: rows.map((row) => this.toCard(row)), total });
  }

  findAlbumsPage(userId: string, query: FavoritesPageQuery) {
    const { rows, total } = this.matches(userId, 'albums', query);
    return Promise.resolve({ items: rows.map((row) => this.toAlbum(row)), total });
  }

  summary(userId: string) {
    const cards = this.active(userId, 'cards').length;
    const albums = this.active(userId, 'albums').length;
    return Promise.resolve({ cards, albums, groups: 0, total: cards + albums });
  }

  private matches(
    userId: string,
    target: FavoriteTargetKey,
    { q, skip, take }: FavoritesPageQuery,
  ) {
    const found = this.active(userId, target)
      .filter((row) =>
        this.nameOf(row)
          .toLowerCase()
          .includes(q?.toLowerCase() ?? ''),
      )
      .sort((a, b) => b.createdAt - a.createdAt);
    return { rows: found.slice(skip, skip + take), total: found.length };
  }

  private nameOf({ target, targetId }: Row) {
    return this.catalog[target][targetId]?.name ?? '';
  }

  private active(userId: string, target: FavoriteTargetKey) {
    return this.rows.filter(
      (row) => row.userId === userId && row.target === target && row.deletedAt === null,
    );
  }

  private activeFor(userId: string, { target, id }: FavoriteRef) {
    return this.active(userId, target).filter(({ targetId }) => targetId === id);
  }

  private toCard(row: Row): FavoriteCardRecord {
    const card = { id: row.targetId, name: this.nameOf(row), number: '10', frontImageUrl: null };
    return {
      id: `fav-${row.createdAt}`,
      favoritedAt: `t${row.createdAt}`,
      card: { ...card, album: null },
    };
  }

  private toAlbum(row: Row): FavoriteAlbumRecord {
    const album = {
      id: row.targetId,
      title: this.nameOf(row),
      publisher: 'Panini',
      coverUrl: null,
    };
    return {
      id: `fav-${row.createdAt}`,
      favoritedAt: `t${row.createdAt}`,
      album: { ...album, totalCards: 54 },
    };
  }
}

const prices: CardPricesReader = {
  lowestPricesByCards: (ids) =>
    Promise.resolve(new Map(ids.includes('messi') ? [['messi', '1750.00']] : [])),
};

const COPA_PROGRESS: AlbumProgress = { ownedCards: 44, totalCards: 54, percentage: 81.48 };
const collections: Record<string, Record<string, AlbumProgress>> = {
  [USER]: { copa: COPA_PROGRESS },
};

const progress: AlbumProgressReader = {
  progressByAlbums: (userId, albumIds) =>
    Promise.resolve(
      new Map(
        Object.entries(collections[userId] ?? {}).filter(([albumId]) => albumIds.includes(albumId)),
      ),
    ),
};

function setup() {
  const repository = new InMemoryFavorites({
    cards: {
      messi: { name: 'Lionel Messi', available: true },
      neymar: { name: 'Neymar Jr', available: true },
      charizard: { name: 'Charizard', available: true },
      rascunho: { name: 'Rascunho', available: false },
    },
    albums: {
      copa: { name: 'Copa do Mundo 2026', available: true },
      destinos: { name: 'Destinos Brilhantes', available: true },
      inativo: { name: 'Pokémon Base Set', available: false },
    },
  });
  const listers = {
    cards: new FavoriteCardsLister(repository, prices),
    albums: new FavoriteAlbumsLister(repository, progress),
  };
  return { repository, service: new FavoritesService(repository, listers) };
}

const card = (id: string): FavoriteRef => ({ target: 'cards', id });
const album = (id: string): FavoriteRef => ({ target: 'albums', id });
const query = (input: Record<string, unknown> = {}) => listFavoritesQuerySchema.parse(input);
const cardNames = (items: unknown[]) => (items as FavoriteCardItem[]).map((item) => item.card.name);
const albumItems = (items: unknown[]) => items as FavoriteAlbumItem[];

describe('FavoritesService: cartas (CCD056)', () => {
  it('CA1: favorita a carta e o estado passa a favoritado', async () => {
    const { service } = setup();

    expect(await service.status(USER, card('messi'))).toEqual({ favorited: false });
    expect(await service.add(USER, card('messi'))).toEqual({ favorited: true });
    expect(await service.status(USER, card('messi'))).toEqual({ favorited: true });
  });

  it('CA2: remover tira a carta dos favoritos e mantém a linha com deleted_at', async () => {
    const { service, repository } = setup();
    await service.add(USER, card('messi'));

    await service.remove(USER, card('messi'));

    expect(await service.status(USER, card('messi'))).toEqual({ favorited: false });
    expect(repository.rows).toHaveLength(1);
    expect(repository.rows[0]?.deletedAt).toEqual(expect.any(Number));
  });

  it('CA3: favoritar duas vezes deixa um só favorito ativo, e refavoritar cria outra linha', async () => {
    const { service, repository } = setup();
    await Promise.all([service.add(USER, card('messi')), service.add(USER, card('messi'))]);
    await service.remove(USER, card('messi'));

    await service.add(USER, card('messi'));

    expect(repository.rows.filter((row) => row.deletedAt === null)).toHaveLength(1);
    expect(repository.rows).toHaveLength(2);
  });

  it('CA4: carta em rascunho, excluída ou inexistente responde CARD_NOT_FOUND e nada é gravado', async () => {
    const { service, repository } = setup();

    await expect(service.add(USER, card('rascunho'))).rejects.toMatchObject({
      statusCode: 404,
      code: 'CARD_NOT_FOUND',
    });
    await expect(service.add(USER, card('nao-existe'))).rejects.toMatchObject({ statusCode: 404 });
    expect(repository.rows).toHaveLength(0);
  });

  it('CA6: lista da mais recente para a mais antiga, com o menor preço ou nulo sem anúncio', async () => {
    const { service } = setup();
    await service.add(USER, card('messi'));
    await service.add(USER, card('neymar'));

    const { items, meta } = await service.list(USER, 'cards', query());

    expect(cardNames(items)).toEqual(['Neymar Jr', 'Lionel Messi']);
    expect((items as FavoriteCardItem[]).map((item) => item.lowestListingPrice)).toEqual([
      null,
      '1750.00',
    ]);
    expect(meta).toEqual({ page: 1, pageSize: 20, total: 2, totalPages: 1 });
  });

  it('CA12: o resumo conta as cartas favoritadas e o total', async () => {
    const { service } = setup();
    await service.add(USER, card('messi'));
    await service.add(USER, card('charizard'));

    expect(await service.summary(USER)).toEqual({ cards: 2, albums: 0, groups: 0, total: 2 });
  });

  it('CA13: a busca filtra as cartas favoritadas pelo nome', async () => {
    const { service } = setup();
    await service.add(USER, card('messi'));
    await service.add(USER, card('neymar'));

    const { items } = await service.list(USER, 'cards', query({ q: 'messi' }));

    expect(cardNames(items)).toEqual(['Lionel Messi']);
  });
});

describe('FavoritesService: álbuns (CCD055)', () => {
  it('CA1: favorita o álbum disponível e o estado passa a favoritado', async () => {
    const { service } = setup();

    expect(await service.status(USER, album('copa'))).toEqual({ favorited: false });
    expect(await service.add(USER, album('copa'))).toEqual({ favorited: true });
    expect(await service.status(USER, album('copa'))).toEqual({ favorited: true });
    expect(await service.status(USER, card('copa'))).toEqual({ favorited: false });
  });

  it('CA4: álbum inativo, excluído ou inexistente responde 404 ALBUM_NOT_FOUND e nada é gravado', async () => {
    const { service, repository } = setup();

    await expect(service.add(USER, album('inativo'))).rejects.toMatchObject({
      statusCode: 404,
      code: 'ALBUM_NOT_FOUND',
    });
    await expect(service.add(USER, album('nao-existe'))).rejects.toMatchObject({
      code: 'ALBUM_NOT_FOUND',
    });
    expect(repository.rows).toHaveLength(0);
  });

  it('CA3: favoritar o mesmo álbum duas vezes deixa um só favorito ativo', async () => {
    const { service, repository } = setup();

    const states = await Promise.all([
      service.add(USER, album('copa')),
      service.add(USER, album('copa')),
    ]);

    expect(states).toEqual([{ favorited: true }, { favorited: true }]);
    expect(repository.rows.filter((row) => row.deletedAt === null)).toHaveLength(1);
  });

  it('CA2: remover tira o álbum dos favoritos e da lista', async () => {
    const { service } = setup();
    await service.add(USER, album('copa'));

    await service.remove(USER, album('copa'));

    expect(await service.status(USER, album('copa'))).toEqual({ favorited: false });
    expect((await service.list(USER, 'albums', query())).items).toEqual([]);
  });

  it('CA6: lista os álbuns do mais recente ao mais antigo, com progresso só para o da coleção', async () => {
    const { service } = setup();
    await service.add(USER, album('copa'));
    await service.add(USER, album('destinos'));

    const { items, meta } = await service.list(USER, 'albums', query());

    expect(albumItems(items).map((item) => [item.album.title, item.progress])).toEqual([
      ['Destinos Brilhantes', null],
      ['Copa do Mundo 2026', COPA_PROGRESS],
    ]);
    expect(meta).toEqual({ page: 1, pageSize: 20, total: 2, totalPages: 1 });
  });

  it('o progresso é o da coleção de quem lista: sem o álbum na coleção, vem nulo', async () => {
    const { service } = setup();
    await service.add(OTHER, album('copa'));

    const { items } = await service.list(OTHER, 'albums', query());

    expect(albumItems(items).map((item) => item.progress)).toEqual([null]);
  });

  it('a busca e a paginação valem para os álbuns, sem misturar com as cartas', async () => {
    const { service } = setup();
    await service.add(USER, album('copa'));
    await service.add(USER, album('destinos'));
    await service.add(USER, card('messi'));

    const searched = await service.list(USER, 'albums', query({ q: 'copa' }));
    const secondPage = await service.list(USER, 'albums', query({ page: 2, pageSize: 1 }));

    expect(albumItems(searched.items).map((item) => item.album.title)).toEqual([
      'Copa do Mundo 2026',
    ]);
    expect(albumItems(secondPage.items).map((item) => item.album.id)).toEqual(['copa']);
    expect(secondPage.meta).toEqual({ page: 2, pageSize: 1, total: 2, totalPages: 2 });
  });
});
