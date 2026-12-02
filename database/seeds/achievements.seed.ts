import type { PrismaClient } from '@/generated/prisma/client';
import { z } from '@/lib/zod';

import { daysAgo, loadSeedData, seedKey } from './load-seed-data';
import { keyResolver, SeedNamespace } from './seed-id';
import { userIdOf } from './users.seed';

const achievementsSchema = z.object({
  achievements: z.array(
    z.object({
      key: seedKey,
      name: z.string().min(1).max(90),
      description: z.string().min(1).max(255),
      icon: z.string().min(1).max(255),
      criteria: z.string().min(1).max(255),
    }),
  ),
  earned: z.array(
    z.object({
      owner: seedKey,
      achievement: seedKey,
      daysAgo: z.number().int().min(0),
      removed: z.boolean().default(false),
    }),
  ),
});

const CATALOG_CREATED_AT = new Date('2026-10-01T12:00:00.000Z');
const ORDER_STEP_MS = 60_000;

const data = loadSeedData('achievements.json', achievementsSchema);

export const achievementIdOf = keyResolver(
  SeedNamespace.achievements,
  data.achievements,
  'achievements.json',
);

export const achievementsSeed = data.achievements.map((achievement, index) => ({
  id: achievementIdOf(achievement.key),
  name: achievement.name,
  description: achievement.description,
  iconUrl: achievement.icon,
  criteria: achievement.criteria,
  createdAt: new Date(CATALOG_CREATED_AT.getTime() + index * ORDER_STEP_MS),
}));

export const userAchievementsSeed = data.earned.map((earned) => ({
  userId: userIdOf(earned.owner),
  achievementId: achievementIdOf(earned.achievement),
  createdAt: daysAgo(earned.daysAgo),
  deletedAt: earned.removed ? daysAgo(earned.daysAgo) : null,
}));

export async function seedAchievements(prisma: PrismaClient): Promise<void> {
  for (const achievement of achievementsSeed) {
    await prisma.achievement.upsert({
      where: { id: achievement.id },
      create: achievement,
      update: achievement,
    });
  }
  for (const earned of userAchievementsSeed) {
    const { userId, achievementId } = earned;
    await prisma.userAchievement.upsert({
      where: { userId_achievementId: { userId, achievementId } },
      create: earned,
      update: {},
    });
  }
}
