import { describe, expect, it } from 'vitest';

import type { PrismaClient } from '@/generated/prisma/client';

import {
  achievementIdOf,
  achievementsSeed,
  seedAchievements,
  userAchievementsSeed,
} from './achievements.seed';
import { userIdOf } from './users.seed';

const activeOf = (owner: string) =>
  userAchievementsSeed.filter(({ userId, deletedAt }) => userId === userIdOf(owner) && !deletedAt);

describe('seed das conquistas (CCD049)', () => {
  it('R12: grava as cinco conquistas do Figma, com o emoji, na ordem da vitrine', () => {
    expect(achievementsSeed.map(({ name, iconUrl }) => `${iconUrl} ${name}`)).toEqual([
      '🏁 Primeiro álbum',
      '🏆 Álbum completo',
      '🃏 100 cartas',
      '👥 Primeiro grupo',
      '⭐ Veterano',
    ]);
    const times = achievementsSeed.map(({ createdAt }) => createdAt.getTime());
    expect(times).toEqual([...times].sort((first, second) => first - second));
  });

  it('CA1 e CA2: a Ana e a Elisa têm 3 conquistas obtidas cada; o Bruno nenhuma', () => {
    const expected = ['primeiro-album', 'album-completo', '100-cartas'].map(achievementIdOf);
    expect(activeOf('ana').map(({ achievementId }) => achievementId)).toEqual(expected);
    expect(activeOf('elisa').map(({ achievementId }) => achievementId)).toEqual(expected);
    expect(activeOf('bruno')).toHaveLength(0);
  });

  it('CA6: a Ana tem uma conquista excluída, "Primeiro grupo"', () => {
    const removed = userAchievementsSeed.filter(({ deletedAt }) => deletedAt !== null);
    expect(removed).toEqual([
      expect.objectContaining({
        userId: userIdOf('ana'),
        achievementId: achievementIdOf('primeiro-grupo'),
      }),
    ]);
  });

  it('grava com upsert sem reativar a conquista de um usuário que já existe', async () => {
    const achievementCalls: unknown[] = [];
    const earnedCalls: { update: unknown }[] = [];
    const prisma = {
      achievement: { upsert: (args: unknown) => Promise.resolve(achievementCalls.push(args)) },
      userAchievement: {
        upsert: (args: { update: unknown }) => Promise.resolve(earnedCalls.push(args)),
      },
    } as unknown as PrismaClient;

    await seedAchievements(prisma);

    expect(achievementCalls).toHaveLength(5);
    expect(earnedCalls).toHaveLength(userAchievementsSeed.length);
    expect(earnedCalls.every(({ update }) => JSON.stringify(update) === '{}')).toBe(true);
  });
});
