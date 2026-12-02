import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { Prisma } from '@/generated/prisma/client';

import type {
  CollectionAlbumRow,
  CollectionAlbumsRepository,
} from './collection-albums.repository';
import { CollectionAlbumsService } from './collection-albums.service';
import { CollectionAlbumNotFoundError } from './collection.errors';
import type { CollectionPrices } from './collection-prices';
import type { AlbumMarks, CollectionRepository } from './collection.repository';

const NOW = new Date('2026-12-01T15:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;

interface AlbumSeed {
  id: string;
  title: string;
  totalCards: number;
  progress: number;
  daysAgo: number;
}

function row({ id, title, totalCards, progress, daysAgo }: AlbumSeed): CollectionAlbumRow {
  return {
    albumId: id,
    progressPercentage: new Prisma.Decimal(progress),
    createdAt: new Date(NOW.getTime() - daysAgo * DAY),
    album: {
      title,
      coverUrl: `https://cdn/${id}.png`,
      publisher: 'Panini',
      description: 'Edição Oficial',
      year: 2026,
      totalCards,
      category: { id: `cat-${id}`, name: 'Futebol / Esportes' },
    },
  };
}

const marks = (albumId: string, owned: number, extraCopies: number): AlbumMarks => ({
  albumId,
  owned,
  extraCopies,
  lastMarkedAt: NOW,
});

const ROWS = [
  row({ id: 'copa', title: 'Copa do Mundo 2026', totalCards: 54, progress: 81.48, daysAgo: 1 }),
  row({ id: 'destinos', title: 'Destinos Brilhantes', totalCards: 120, progress: 60, daysAgo: 5 }),
  row({ id: 'romance', title: 'Romance Dawn', totalCards: 50, progress: 90, daysAgo: 3 }),
  row({ id: 'legend', title: 'Legend of Blue Eyes', totalCards: 40, progress: 57.5, daysAgo: 9 }),
];

let collections: {
  findOrCreateByUserId: Mock<CollectionRepository['findOrCreateByUserId']>;
  countMarksByAlbum: Mock<CollectionRepository['countMarksByAlbum']>;
};
let albums: {
  findAlbums: Mock<CollectionAlbumsRepository['findAlbums']>;
  removeAlbum: Mock<CollectionAlbumsRepository['removeAlbum']>;
};
let prices: { averagePricesByAlbum: Mock<CollectionPrices['averagePricesByAlbum']> };
let service: CollectionAlbumsService;

const titlesOf = (items: { title: string }[]) => items.map(({ title }) => title);

beforeEach(() => {
  collections = {
    findOrCreateByUserId: vi
      .fn<CollectionRepository['findOrCreateByUserId']>()
      .mockResolvedValue({ id: 'colecao-1', owner: { name: 'Elisa', createdAt: NOW } }),
    countMarksByAlbum: vi
      .fn<CollectionRepository['countMarksByAlbum']>()
      .mockResolvedValue([marks('copa', 44, 6), marks('romance', 45, 4)]),
  };
  albums = {
    findAlbums: vi.fn<CollectionAlbumsRepository['findAlbums']>().mockResolvedValue(ROWS),
    removeAlbum: vi.fn<CollectionAlbumsRepository['removeAlbum']>().mockResolvedValue(true),
  };
  prices = {
    averagePricesByAlbum: vi
      .fn<CollectionPrices['averagePricesByAlbum']>()
      .mockResolvedValue(new Map([['copa', 15000]])),
  };
  service = new CollectionAlbumsService({ collections, albums, prices, now: () => NOW });
});

describe('CollectionAlbumsService.listAlbums', () => {
  it('CA1: devolve os álbuns da coleção do cliente com os campos do cartão', async () => {
    const items = await service.listAlbums('usuario-1', 'recent');

    expect(collections.findOrCreateByUserId).toHaveBeenCalledWith('usuario-1');
    expect(albums.findAlbums).toHaveBeenCalledWith('colecao-1');
    expect(items).toHaveLength(4);
    expect(items[0]).toEqual({
      albumId: 'copa',
      title: 'Copa do Mundo 2026',
      coverUrl: 'https://cdn/copa.png',
      publisher: 'Panini',
      description: 'Edição Oficial',
      year: 2026,
      category: { id: 'cat-copa', name: 'Futebol / Esportes' },
      totalCards: 54,
      ownedCards: 44,
      missingCards: 10,
      extraCopies: 6,
      progressPercentage: 81.48,
      estimatedValue: '150.00',
    });
  });

  it('CA3: o valor estimado vem da soma por álbum, e o álbum sem preço vale zero', async () => {
    const items = await service.listAlbums('usuario-1', 'recent');

    expect(prices.averagePricesByAlbum).toHaveBeenCalledWith('colecao-1', {
      from: new Date(NOW.getTime() - 30 * DAY),
      to: NOW,
    });
    expect(items.map(({ estimatedValue }) => estimatedValue)).toEqual([
      '150.00',
      '0.00',
      '0.00',
      '0.00',
    ]);
  });

  it('R11: álbum sem marcação tem todas as cartas faltando, e faltantes nunca ficam negativas', async () => {
    collections.countMarksByAlbum.mockResolvedValue([marks('legend', 41, 0)]);

    const items = await service.listAlbums('usuario-1', 'recent');

    expect(items.find(({ albumId }) => albumId === 'destinos')).toMatchObject({
      ownedCards: 0,
      missingCards: 120,
      extraCopies: 0,
    });
    expect(items.find(({ albumId }) => albumId === 'legend')?.missingCards).toBe(0);
  });

  it('CA11: abre do álbum adicionado por último para o mais antigo', async () => {
    albums.findAlbums.mockResolvedValue([...ROWS].reverse());

    const items = await service.listAlbums('usuario-1', 'recent');

    expect(titlesOf(items)).toEqual([
      'Copa do Mundo 2026',
      'Romance Dawn',
      'Destinos Brilhantes',
      'Legend of Blue Eyes',
    ]);
  });

  it('CA11: "Maior progresso" começa pelo mais completo e desempata pelo nome', async () => {
    albums.findAlbums.mockResolvedValue([
      ...ROWS,
      row({ id: 'album-b', title: 'Brasileirão', totalCards: 10, progress: 60, daysAgo: 2 }),
    ]);

    const items = await service.listAlbums('usuario-1', 'progress');

    expect(titlesOf(items)).toEqual([
      'Romance Dawn',
      'Copa do Mundo 2026',
      'Brasileirão',
      'Destinos Brilhantes',
      'Legend of Blue Eyes',
    ]);
  });

  it('L19: "Nome" ordena sem diferenciar maiúsculas e acentos', async () => {
    albums.findAlbums.mockResolvedValue([
      row({ id: 'z', title: 'zumbis', totalCards: 1, progress: 0, daysAgo: 1 }),
      row({ id: 'e', title: 'Épicos', totalCards: 1, progress: 0, daysAgo: 2 }),
      row({ id: 'a', title: 'abelhas', totalCards: 1, progress: 0, daysAgo: 3 }),
      row({ id: 'f', title: 'Futebol', totalCards: 1, progress: 0, daysAgo: 4 }),
    ]);

    const items = await service.listAlbums('usuario-1', 'name');

    expect(titlesOf(items)).toEqual(['abelhas', 'Épicos', 'Futebol', 'zumbis']);
  });

  it('CA5: sem álbuns, a lista vem vazia', async () => {
    albums.findAlbums.mockResolvedValue([]);
    collections.countMarksByAlbum.mockResolvedValue([]);
    prices.averagePricesByAlbum.mockResolvedValue(new Map());

    expect(await service.listAlbums('usuario-1', 'recent')).toEqual([]);
  });
});

describe('CollectionAlbumsService.removeAlbum (CCD011)', () => {
  it('CA2: remove o álbum da coleção do próprio cliente, na hora do relógio', async () => {
    await service.removeAlbum('usuario-1', 'copa');

    expect(collections.findOrCreateByUserId).toHaveBeenCalledWith('usuario-1');
    expect(albums.removeAlbum).toHaveBeenCalledWith({
      collectionId: 'colecao-1',
      albumId: 'copa',
      removedAt: NOW,
    });
  });

  it('CA5: álbum fora da coleção ou já removido responde 404 COLLECTION_ALBUM_NOT_FOUND', async () => {
    albums.removeAlbum.mockResolvedValue(false);

    const removal = service.removeAlbum('usuario-1', 'fora-da-colecao');

    await expect(removal).rejects.toBeInstanceOf(CollectionAlbumNotFoundError);
    await expect(removal).rejects.toMatchObject({
      statusCode: 404,
      code: 'COLLECTION_ALBUM_NOT_FOUND',
    });
  });
});
