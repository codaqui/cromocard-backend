import type { PrismaClient } from '@/generated/prisma/client';
import { FavoriteType } from '@/generated/prisma/enums';
import { z } from '@/lib/zod';

import { albumIdOf, cardIdOf } from './catalog.seed';
import { groupIdOf } from './community.seed';
import { daysAgo, loadSeedData, seedKey } from './load-seed-data';
import { SeedNamespace, seedId } from './seed-id';
import { userIdOf } from './users.seed';

const favoritedDaysAgo = z.number().int().min(0);

const favoritesSchema = z.object({
  cards: z.array(z.object({ user: seedKey, card: seedKey, daysAgo: favoritedDaysAgo })),
  albums: z.array(z.object({ user: seedKey, album: seedKey, daysAgo: favoritedDaysAgo })),
  groups: z.array(z.object({ user: seedKey, group: seedKey, daysAgo: favoritedDaysAgo })),
});

const favorites = loadSeedData('favorites.json', favoritesSchema);

export const favoriteCardsSeed = favorites.cards.map(({ user, card, daysAgo: days }) => ({
  id: seedId(SeedNamespace.favorites, `${user}-${card}`),
  userId: userIdOf(user),
  type: FavoriteType.CARD,
  cardId: cardIdOf(card),
  createdAt: daysAgo(days),
}));

export const favoriteAlbumsSeed = favorites.albums.map(({ user, album, daysAgo: days }) => ({
  id: seedId(SeedNamespace.favorites, `${user}-album-${album}`),
  userId: userIdOf(user),
  type: FavoriteType.ALBUM,
  albumId: albumIdOf(album),
  createdAt: daysAgo(days),
}));

export const favoriteGroupsSeed = favorites.groups.map(({ user, group, daysAgo: days }) => ({
  id: seedId(SeedNamespace.favorites, `${user}-group-${group}`),
  userId: userIdOf(user),
  type: FavoriteType.GROUP,
  groupId: groupIdOf(group),
  createdAt: daysAgo(days),
}));

export async function seedFavorites(prisma: PrismaClient): Promise<void> {
  for (const data of [...favoriteCardsSeed, ...favoriteAlbumsSeed, ...favoriteGroupsSeed]) {
    await prisma.favorite.upsert({ where: { id: data.id }, create: data, update: {} });
  }
}
