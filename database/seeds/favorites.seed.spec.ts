import { describe, expect, it } from 'vitest';

import type { PrismaClient } from '@/generated/prisma/client';
import { z } from '@/lib/zod';

import { cardIdOf } from './catalog.seed';
import { favoriteCardsSeed, seedFavorites } from './favorites.seed';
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

describe('seed dos favoritos (CCD056)', () => {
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

  it('grava cada favorito com upsert sem reativar um favorito que a Ana removeu', async () => {
    const calls: unknown[] = [];
    const prisma = {
      favorite: { upsert: (args: unknown) => Promise.resolve(calls.push(args)) },
    } as unknown as PrismaClient;

    await seedFavorites(prisma);

    expect(calls).toHaveLength(3);
    expect(calls[0]).toMatchObject({ create: { type: 'CARD' }, update: {} });
  });
});
