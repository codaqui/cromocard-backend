import { describe, expect, it } from 'vitest';

import type { AlbumProgress, AlbumProgressReader } from '@/domains/collection/collection.contract';
import type { CardPricesReader } from '@/domains/marketplace/listings/listings.contract';
import { GroupStatus } from '@/generated/prisma/enums';

import { availabilityOf, groupAvailability } from './favorite-availability';
import {
  FavoriteAlbumsLister,
  FavoriteCardsLister,
  FavoriteGroupsLister,
} from './favorite-listers';
import type { FavoriteTargetKey } from './favorite-targets';
import type {
  FavoriteAlbumsPages,
  FavoriteCardsPages,
  FavoriteGroupsPages,
  FavoritesPageQuery,
  FavoritesRepository,
} from './favorites.repository';
import { FavoritesService } from './favorites.service';
import type {
  FavoriteAlbumItem,
  FavoriteAlbumRecord,
  FavoriteCardItem,
  FavoriteCardRecord,
  FavoriteGroupItem,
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

interface CatalogItem {
  name: string;
  available: boolean;
}

interface GroupEntry {
  name: string;
  status: GroupStatus;
  members: string[];
  muted?: string[];
}

interface Catalog {
  cards: Record<string, CatalogItem>;
  albums: Record<string, CatalogItem>;
  groups: Record<string, GroupEntry>;
}

class InMemoryFavorites
  implements FavoritesRepository, FavoriteCardsPages, FavoriteAlbumsPages, FavoriteGroupsPages
{
  rows: Row[] = [];
  private clock = 0;

  constructor(readonly catalog: Catalog) {}

  targetAvailability(userId: string, { target, id }: FavoriteRef) {
    if (target === 'groups')
      return Promise.resolve(groupAvailability(this.groupAccess(userId, id)));
    return Promise.resolve(availabilityOf(this.catalog[target][id]?.available ?? false));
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

  findGroupsPage(userId: string, query: FavoritesPageQuery) {
    const { rows, total } = this.matches(userId, 'groups', query);
    return Promise.resolve({ items: rows.map((row) => this.toGroup(userId, row)), total });
  }

  summary(userId: string) {
    const cards = this.active(userId, 'cards').length;
    const albums = this.active(userId, 'albums').length;
    const groups = this.active(userId, 'groups').filter((row) =>
      this.visibleTo(userId, row),
    ).length;
    return Promise.resolve({ cards, albums, groups, total: cards + albums + groups });
  }

  private matches(
    userId: string,
    target: FavoriteTargetKey,
    { q, skip, take }: FavoritesPageQuery,
  ) {
    const found = this.active(userId, target)
      .filter((row) => this.visibleTo(userId, row))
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

  private groupAccess(userId: string, id: string) {
    const group = this.catalog.groups[id];
    return group ? { status: group.status, isMember: group.members.includes(userId) } : null;
  }

  private visibleTo(userId: string, { target, targetId }: Row) {
    return target !== 'groups' || (this.groupAccess(userId, targetId)?.isMember ?? false);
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

  private toGroup(userId: string, row: Row): FavoriteGroupItem {
    const { name, members, muted = [] } = this.catalog.groups[row.targetId] as GroupEntry;
    return {
      id: `fav-${row.createdAt}`,
      favoritedAt: `t${row.createdAt}`,
      group: { id: row.targetId, name, memberCount: members.length },
      muted: muted.includes(userId),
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

const groupsCatalog = (): Record<string, GroupEntry> => ({
  trocas: {
    name: 'Trocas da Copa 2026',
    status: GroupStatus.ACTIVE,
    members: [USER, OTHER, 'carla', 'diego'],
  },
  pokemon: {
    name: 'Mestres Pokémon',
    status: GroupStatus.ACTIVE,
    members: [USER, OTHER],
    muted: [USER],
  },
  magic: { name: 'Veteranos do Magic', status: GroupStatus.SUSPENDED, members: [USER, 'diego'] },
  advertido: { name: 'Trocas Advertidas', status: GroupStatus.WARNED, members: [USER] },
  alheio: { name: 'Grupo Alheio', status: GroupStatus.ACTIVE, members: [OTHER] },
  alheioSuspenso: { name: 'Suspenso Alheio', status: GroupStatus.SUSPENDED, members: [OTHER] },
});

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
    groups: groupsCatalog(),
  });
  const listers = {
    cards: new FavoriteCardsLister(repository, prices),
    albums: new FavoriteAlbumsLister(repository, progress),
    groups: new FavoriteGroupsLister(repository),
  };
  return { repository, service: new FavoritesService(repository, listers) };
}

const card = (id: string): FavoriteRef => ({ target: 'cards', id });
const album = (id: string): FavoriteRef => ({ target: 'albums', id });
const group = (id: string): FavoriteRef => ({ target: 'groups', id });
const groupItems = (items: unknown[]) => items as FavoriteGroupItem[];
const groupNames = (items: unknown[]) => groupItems(items).map((item) => item.group.name);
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

describe('FavoritesService: grupos (CCD057)', () => {
  it('CA1: o membro favorita o grupo e o estado passa a favoritado, sem tocar nos outros alvos', async () => {
    const { service, repository } = setup();

    expect(await service.status(USER, group('trocas'))).toEqual({ favorited: false });
    expect(await service.add(USER, group('trocas'))).toEqual({ favorited: true });
    expect(await service.status(USER, group('trocas'))).toEqual({ favorited: true });
    expect(await service.status(USER, album('trocas'))).toEqual({ favorited: false });
    expect(repository.rows).toMatchObject([{ target: 'groups', targetId: 'trocas' }]);
  });

  it('CA2: remover tira o grupo dos favoritos e da lista', async () => {
    const { service } = setup();
    await service.add(USER, group('trocas'));

    await service.remove(USER, group('trocas'));

    expect(await service.status(USER, group('trocas'))).toEqual({ favorited: false });
    expect((await service.list(USER, 'groups', query())).items).toEqual([]);
  });

  it('CA3: favoritar duas vezes deixa um só favorito ativo, e refavoritar cria outra linha', async () => {
    const { service, repository } = setup();

    const states = await Promise.all([
      service.add(USER, group('trocas')),
      service.add(USER, group('trocas')),
    ]);
    await service.remove(USER, group('trocas'));
    await service.add(USER, group('trocas'));

    expect(states).toEqual([{ favorited: true }, { favorited: true }]);
    expect(repository.rows.filter((row) => row.deletedAt === null)).toHaveLength(1);
    expect(repository.rows).toHaveLength(2);
  });

  it('CA4: o grupo WARNED fica disponível e é gravado', async () => {
    const { service } = setup();

    expect(await service.add(USER, group('advertido'))).toEqual({ favorited: true });
    expect(await service.status(USER, group('advertido'))).toEqual({ favorited: true });
  });

  it('CA4: o grupo suspenso responde 422 GROUP_UNAVAILABLE e nada é gravado', async () => {
    const { service, repository } = setup();

    await expect(service.add(USER, group('magic'))).rejects.toMatchObject({
      statusCode: 422,
      code: 'GROUP_UNAVAILABLE',
      message: 'Este grupo não está disponível para ser favoritado.',
    });
    expect(repository.rows).toHaveLength(0);
  });

  it('CA4: o grupo excluído ou inexistente responde 404 GROUP_NOT_FOUND e nada é gravado', async () => {
    const { service, repository } = setup();
    delete repository.catalog.groups.trocas;

    await expect(service.add(USER, group('trocas'))).rejects.toMatchObject({
      statusCode: 404,
      code: 'GROUP_NOT_FOUND',
    });
    await expect(service.add(USER, group('nao-existe'))).rejects.toMatchObject({
      code: 'GROUP_NOT_FOUND',
    });
    expect(repository.rows).toHaveLength(0);
  });

  it('CA9: quem não é membro ou saiu do grupo recebe 403 NOT_GROUP_MEMBER e nada é gravado', async () => {
    const { service, repository } = setup();
    repository.catalog.groups.trocas?.members.splice(0, 1);

    await expect(service.add(USER, group('alheio'))).rejects.toMatchObject({
      statusCode: 403,
      code: 'NOT_GROUP_MEMBER',
    });
    await expect(service.add(USER, group('trocas'))).rejects.toMatchObject({
      code: 'NOT_GROUP_MEMBER',
    });
    expect(repository.rows).toHaveLength(0);
  });

  it('CA9: a recusa segue a ordem 404 → 403 → 422', async () => {
    const { service } = setup();

    await expect(service.add(USER, group('alheioSuspenso'))).rejects.toMatchObject({
      code: 'NOT_GROUP_MEMBER',
    });
    await expect(service.add(OTHER, group('magic'))).rejects.toMatchObject({
      code: 'NOT_GROUP_MEMBER',
    });
    await expect(service.add(USER, group('magic'))).rejects.toMatchObject({
      code: 'GROUP_UNAVAILABLE',
    });
  });

  it('CA6 e CA11: lista do mais recente ao mais antigo, com os membros ativos e o silêncio de quem lista', async () => {
    const { service } = setup();
    await service.add(USER, group('trocas'));
    await service.add(USER, group('pokemon'));

    const { items, meta } = await service.list(USER, 'groups', query());

    expect(groupItems(items)).toEqual([
      {
        id: 'fav-2',
        favoritedAt: 't2',
        group: { id: 'pokemon', name: 'Mestres Pokémon', memberCount: 2 },
        muted: true,
      },
      {
        id: 'fav-1',
        favoritedAt: 't1',
        group: { id: 'trocas', name: 'Trocas da Copa 2026', memberCount: 4 },
        muted: false,
      },
    ]);
    expect(meta).toEqual({ page: 1, pageSize: 20, total: 2, totalPages: 1 });
  });

  it('CA11: o silêncio é de quem lista: o mesmo grupo aparece com notificações ativas para outro membro', async () => {
    const { service } = setup();
    await service.add(OTHER, group('pokemon'));

    const { items } = await service.list(OTHER, 'groups', query());

    expect(groupItems(items).map((item) => item.muted)).toEqual([false]);
  });

  it('CA10: o grupo some da lista de quem sai, o favorito continua ativo e volta quando a pessoa entra de novo', async () => {
    const { service, repository } = setup();
    await service.add(USER, group('trocas'));
    const trocas = repository.catalog.groups.trocas as GroupEntry;

    trocas.members = trocas.members.filter((member) => member !== USER);
    const afterLeaving = await service.list(USER, 'groups', query());
    trocas.members.push(USER);
    const afterReturning = await service.list(USER, 'groups', query());

    expect(afterLeaving.items).toEqual([]);
    expect(repository.rows).toMatchObject([{ targetId: 'trocas', deletedAt: null }]);
    expect(groupNames(afterReturning.items)).toEqual(['Trocas da Copa 2026']);
  });

  it('CA10: o grupo favoritado que é suspenso continua na lista, e o excluído some', async () => {
    const { service, repository } = setup();
    await service.add(USER, group('trocas'));
    await service.add(USER, group('pokemon'));

    Object.assign(repository.catalog.groups.trocas as GroupEntry, {
      status: GroupStatus.SUSPENDED,
    });
    delete repository.catalog.groups.pokemon;

    expect(groupNames((await service.list(USER, 'groups', query())).items)).toEqual([
      'Trocas da Copa 2026',
    ]);
  });

  it('CA12: o resumo soma os grupos de que o usuário é membro e deixa de fora o grupo de que ele saiu', async () => {
    const { service, repository } = setup();
    await service.add(USER, card('messi'));
    await service.add(USER, card('neymar'));
    for (const key of ['trocas', 'pokemon', 'advertido', 'magic']) {
      Object.assign(repository.catalog.groups[key] as GroupEntry, { status: GroupStatus.ACTIVE });
      await service.add(USER, group(key));
    }
    const advertido = repository.catalog.groups.advertido as GroupEntry;

    advertido.members = [];

    expect(await service.summary(USER)).toEqual({ cards: 2, albums: 0, groups: 3, total: 5 });
  });

  it('CA10: o grupo excluído sai do resumo, e o suspenso continua contando', async () => {
    const { service, repository } = setup();
    await service.add(USER, group('trocas'));
    await service.add(USER, group('pokemon'));

    Object.assign(repository.catalog.groups.trocas as GroupEntry, {
      status: GroupStatus.SUSPENDED,
    });
    delete repository.catalog.groups.pokemon;

    expect(await service.summary(USER)).toEqual({ cards: 0, albums: 0, groups: 1, total: 1 });
  });

  it('CA13: a busca filtra os grupos favoritados pelo nome, sem misturar com os outros alvos', async () => {
    const { service } = setup();
    await service.add(USER, group('trocas'));
    await service.add(USER, group('pokemon'));
    await service.add(USER, album('copa'));

    const found = await service.list(USER, 'groups', query({ q: 'mestres' }));
    const none = await service.list(USER, 'groups', query({ q: 'copa do mundo' }));

    expect(groupNames(found.items)).toEqual(['Mestres Pokémon']);
    expect(none.items).toEqual([]);
  });

  it('CA15: com 25 grupos favoritados, a primeira página traz os 20 mais recentes e a segunda os 5 restantes', async () => {
    const { service, repository } = setup();
    const keys = Array.from({ length: 25 }, (_, index) => `g${index + 1}`);
    keys.forEach((key) => {
      repository.catalog.groups[key] = { name: key, status: GroupStatus.ACTIVE, members: [USER] };
    });
    for (const key of keys) await service.add(USER, group(key));

    const first = await service.list(USER, 'groups', query());
    const second = await service.list(USER, 'groups', query({ page: 2 }));

    expect(groupNames(first.items)).toEqual(keys.slice(5).reverse());
    expect(first.meta).toEqual({ page: 1, pageSize: 20, total: 25, totalPages: 2 });
    expect(groupNames(second.items)).toEqual(keys.slice(0, 5).reverse());
  });
});
