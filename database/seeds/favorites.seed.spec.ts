import { describe, expect, it } from 'vitest';

import type { PrismaClient } from '@/generated/prisma/client';
import { z } from '@/lib/zod';

import { albumIdOf, cardIdOf } from './catalog.seed';
import { favoriteAlbumsSeed, favoriteCardsSeed, seedFavorites } from './favorites.seed';
import { loadSeedData } from './load-seed-data';
import { userIdOf } from './users.seed';

const marketplace = loadSeedData(
  'marketplace.json',
  z.object({ listings: z.array(z.object({ card: z.string(), status: z.string() })) }),
);
const listedCardIds = new Set(
  marketplace.listings
    .filter(({ status }) => status === 'ACTIVE')
    .map(({ card }) => cardIdOf(card)),
);

const collection = loadSeedData(
  'collection.json',
  z.object({ owner: z.string(), albums: z.array(z.object({ album: z.string() })) }),
);
const collectorId = userIdOf(collection.owner);
const collectionAlbumIds = new Set(collection.albums.map(({ album }) => albumIdOf(album)));

const albums = loadSeedData(
  'albums.json',
  z.array(z.object({ key: z.string(), status: z.string().optional() })),
);
const inactiveAlbumIds = new Set(
  albums.filter(({ status }) => status === 'INACTIVE').map(({ key }) => albumIdOf(key)),
);

describe('seed dos favoritos (CCD055 e CCD056)', () => {
  it('CA6: a Ana tem 3 cartas favoritas em dias diferentes, uma delas sem anúncio ativo', () => {
    expect(favoriteCardsSeed).toHaveLength(3);
    expect(new Set(favoriteCardsSeed.map(({ userId }) => userId))).toEqual(
      new Set([userIdOf('ana')]),
    );
    expect(new Set(favoriteCardsSeed.map(({ createdAt }) => createdAt.toDateString())).size).toBe(
      3,
    );
    expect(favoriteCardsSeed.filter(({ cardId }) => !listedCardIds.has(cardId))).toHaveLength(1);
  });

  it('CCD055: mais de um usuário favorita álbuns, só álbuns ativos, sem repetir o mesmo par', () => {
    const pairs = favoriteAlbumsSeed.map(({ userId, albumId }) => `${userId}:${albumId}`);

    expect(new Set(favoriteAlbumsSeed.map(({ userId }) => userId)).size).toBeGreaterThan(1);
    expect(new Set(pairs).size).toBe(pairs.length);
    expect(favoriteAlbumsSeed.filter(({ albumId }) => inactiveAlbumIds.has(albumId))).toEqual([]);
  });

  it('CCD055: quem tem coleção favorita um álbum dela, que mostra o progresso, e um fora dela', () => {
    const albumIds = favoriteAlbumsSeed
      .filter(({ userId }) => userId === collectorId)
      .map(({ albumId }) => albumId);

    expect(albumIds.filter((albumId) => collectionAlbumIds.has(albumId))).not.toHaveLength(0);
    expect(albumIds.filter((albumId) => !collectionAlbumIds.has(albumId))).not.toHaveLength(0);
  });

  it('grava cartas e álbuns com upsert, sem reativar um favorito que o usuário removeu', async () => {
    const calls: unknown[] = [];
    const prisma = {
      favorite: { upsert: (args: unknown) => Promise.resolve(calls.push(args)) },
    } as unknown as PrismaClient;

    await seedFavorites(prisma);

    expect(calls).toHaveLength(favoriteCardsSeed.length + favoriteAlbumsSeed.length);
    expect(calls[0]).toMatchObject({ create: { type: 'CARD' }, update: {} });
    expect(calls.at(-1)).toMatchObject({ create: { type: 'ALBUM' }, update: {} });
  });
});
