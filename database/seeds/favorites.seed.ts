import type { PrismaClient } from '@/generated/prisma/client';
import { FavoriteType } from '@/generated/prisma/enums';
import { z } from '@/lib/zod';

import { cardIdOf } from './catalog.seed';
import { daysAgo, loadSeedData, seedKey } from './load-seed-data';
import { SeedNamespace, seedId } from './seed-id';
import { userIdOf } from './users.seed';

const favoritesSchema = z.object({
  owner: seedKey,
  cards: z.array(z.object({ card: seedKey, daysAgo: z.number().int().min(0) })),
});

const favorites = loadSeedData('favorites.json', favoritesSchema);

export const favoriteCardsSeed = favorites.cards.map(({ card, daysAgo: days }) => ({
  id: seedId(SeedNamespace.favorites, `${favorites.owner}-${card}`),
  userId: userIdOf(favorites.owner),
  type: FavoriteType.CARD,
  cardId: cardIdOf(card),
  createdAt: daysAgo(days),
}));

export async function seedFavorites(prisma: PrismaClient): Promise<void> {
  for (const data of favoriteCardsSeed) {
    await prisma.favorite.upsert({ where: { id: data.id }, create: data, update: {} });
  }
}
