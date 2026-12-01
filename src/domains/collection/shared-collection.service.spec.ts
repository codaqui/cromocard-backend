import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Prisma } from '@/generated/prisma/client';

import type { CollectionAlbumRow } from './collection-albums.repository';
import type {
  CollectionCardsFilter,
  CollectionCardsPageQuery,
  PricedCardRow,
} from './collection-cards.repository';
import type { PublicOwner } from './collection-sharing.repository';
import type { AlbumMarks } from './collection.repository';
import { SharedCollectionService } from './shared-collection.service';

const NOW = new Date('2026-12-01T15:00:00.000Z');

type AlbumSeed = [albumId: string, title: string, totalCards: number, progress: number];

function albumRow([albumId, title, totalCards, progress]: AlbumSeed) {
  return {
    albumId,
    progressPercentage: new Prisma.Decimal(progress),
    createdAt: NOW,
    album: {
      title,
      coverUrl: `https://cdn/${albumId}.png`,
      publisher: 'Panini',
      description: null,
      year: 2026,
      totalCards,
      category: null,
    },
  } satisfies CollectionAlbumRow;
}

const ALBUMS = (
  [
    ['copa', 'Copa do Mundo 2026', 54, 81.48],
    ['destinos', 'Destinos Brilhantes', 120, 60],
    ['romance', 'Romance Dawn', 50, 90],
    ['legend', 'Legend of Blue Eyes', 40, 57.5],
  ] satisfies AlbumSeed[]
).map(albumRow);

const MARKS: AlbumMarks[] = [
  { albumId: 'copa', owned: 44, extraCopies: 6, lastMarkedAt: NOW },
  { albumId: 'romance', owned: 45, extraCopies: 0, lastMarkedAt: NOW },
];

function card(cardId: string, albumId: string, status: PricedCardRow['status']): PricedCardRow {
  return {
    cardId,
    name: `Carta ${cardId}`,
    frontImageUrl: null,
    album: { id: albumId, title: albumId },
    category: null,
    status,
    quantity: status === 'MISSING' ? 0 : 2,
    averageCents: 210000,
    lowestListingCents: 179000,
  };
}

const CARDS = [
  card('messi', 'copa', 'DUPLICATE'),
  card('neymar', 'copa', 'MISSING'),
  card('luffy', 'romance', 'OWNED'),
];

const OWNERS: Record<string, PublicOwner> = {
  'ana.colecionadora': {
    id: 'user-ana',
    username: 'ana.colecionadora',
    collection: { id: 'colecao-ana', isPublic: true },
  },
  'bruno.privado': {
    id: 'user-bruno',
    username: 'bruno.privado',
    collection: { id: 'colecao-bruno', isPublic: false },
  },
  'carla.sem.colecao': { id: 'user-carla', username: 'carla.sem.colecao', collection: null },
};

function findPage(id: string, { albumId }: CollectionCardsFilter, page: CollectionCardsPageQuery) {
  const rows = id === 'colecao-ana' ? CARDS.filter((row) => row.album.id === albumId) : [];
  return Promise.resolve({
    rows: rows.slice(page.skip, page.skip + page.take),
    total: rows.length,
  });
}

const deps = {
  sharing: {
    findPublicOwner: vi.fn((username: string) => Promise.resolve(OWNERS[username] ?? null)),
  },
  collections: { countMarksByAlbum: vi.fn(() => Promise.resolve(MARKS)) },
  albums: { findAlbums: vi.fn(() => Promise.resolve(ALBUMS)) },
  cards: { findPage: vi.fn(findPage) },
  now: () => NOW,
};

let service: SharedCollectionService;

beforeEach(() => {
  vi.clearAllMocks();
  service = new SharedCollectionService(deps);
});

describe('SharedCollectionService.getSharedCollection', () => {
  it('CA6 e CA14: coleção pública devolve o dono e os 4 álbuns com o progresso e as possuídas', async () => {
    const shared = await service.getSharedCollection('ana.colecionadora');

    expect(shared.owner).toEqual({ id: 'user-ana', username: 'ana.colecionadora' });
    expect(shared.isPublic).toBe(true);
    expect(shared.albums).toHaveLength(4);
    expect(shared.albums[0]).toEqual({
      albumId: 'copa',
      title: 'Copa do Mundo 2026',
      coverUrl: 'https://cdn/copa.png',
      totalCards: 54,
      ownedCards: 44,
      progressPercentage: 81.48,
    });
    expect(shared.albums.map(({ ownedCards }) => ownedCards)).toEqual([44, 0, 45, 0]);
  });

  it('CA15: coleção privada devolve o perfil sem os álbuns e nem lê os álbuns', async () => {
    await expect(service.getSharedCollection('bruno.privado')).resolves.toEqual({
      owner: { id: 'user-bruno', username: 'bruno.privado' },
      isPublic: false,
      albums: [],
    });
    expect(deps.albums.findAlbums).not.toHaveBeenCalled();
  });

  it('CA15: sem coleção ativa, o perfil aparece sem os álbuns', async () => {
    const shared = await service.getSharedCollection('carla.sem.colecao');

    expect(shared).toMatchObject({ isPublic: false, albums: [] });
  });

  it('CA15: nome de usuário que não existe responde 404 PROFILE_NOT_FOUND', async () => {
    await expect(service.getSharedCollection('ninguem')).rejects.toMatchObject({
      statusCode: 404,
      code: 'PROFILE_NOT_FOUND',
    });
  });
});

describe('SharedCollectionService.listAlbumCards', () => {
  const firstPage = { page: 1, pageSize: 24 };

  it('CA6: devolve as cartas do álbum com a marcação do dono e sem preço', async () => {
    const { items, meta } = await service.listAlbumCards('ana.colecionadora', 'copa', firstPage);

    expect(items).toEqual([
      {
        cardId: 'messi',
        name: 'Carta messi',
        frontImageUrl: null,
        status: 'DUPLICATE',
        quantity: 2,
      },
      {
        cardId: 'neymar',
        name: 'Carta neymar',
        frontImageUrl: null,
        status: 'MISSING',
        quantity: 0,
      },
    ]);
    expect(meta).toEqual({ page: 1, pageSize: 24, total: 2, totalPages: 1 });
  });

  it('R9: pagina as cartas do álbum', async () => {
    const { items, meta } = await service.listAlbumCards('ana.colecionadora', 'copa', {
      page: 2,
      pageSize: 1,
    });

    expect(items.map(({ cardId }) => cardId)).toEqual(['neymar']);
    expect(meta.totalPages).toBe(2);
  });

  it('CA6: com a coleção privada, as cartas respondem 404 COLLECTION_NOT_FOUND', async () => {
    await expect(service.listAlbumCards('bruno.privado', 'copa', firstPage)).rejects.toMatchObject({
      statusCode: 404,
      code: 'COLLECTION_NOT_FOUND',
    });
    expect(deps.cards.findPage).not.toHaveBeenCalled();
  });

  it('CA15: sem coleção ativa, as cartas respondem 404 COLLECTION_NOT_FOUND', async () => {
    await expect(
      service.listAlbumCards('carla.sem.colecao', 'copa', firstPage),
    ).rejects.toMatchObject({ code: 'COLLECTION_NOT_FOUND' });
  });

  it('R15: as cartas de um nome de usuário que não existe respondem 404 PROFILE_NOT_FOUND', async () => {
    await expect(service.listAlbumCards('ninguem', 'copa', firstPage)).rejects.toMatchObject({
      code: 'PROFILE_NOT_FOUND',
    });
  });
});
