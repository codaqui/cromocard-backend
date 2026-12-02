import { describe, expect, it } from 'vitest';

import type { AchievementGrantsRepository } from './achievement-grants.repository';
import { AchievementGrantsService } from './achievement-grants.service';
import { type AchievementCriterion, oneYearBefore } from './achievements.criteria';

const NOW = new Date('2026-12-01T03:00:00.000Z');

const CATALOG = [
  { id: 'a1', name: 'Primeiro álbum' },
  { id: 'a2', name: 'Álbum completo' },
  { id: 'a3', name: '100 cartas' },
  { id: 'a4', name: 'Primeiro grupo' },
  { id: 'a5', name: 'Veterano' },
];

type Eligibility = Partial<Record<AchievementCriterion, string[]>>;

function memoryRepository(eligible: Eligibility, catalog = CATALOG) {
  const granted = new Set<string>();
  const calls: { criterion: AchievementCriterion; now: Date }[] = [];
  const repository: AchievementGrantsRepository = {
    listActive: () => Promise.resolve(catalog),
    findEligibleUserIds: (criterion, achievementId, now) => {
      calls.push({ criterion, now });
      const users = eligible[criterion] ?? [];
      return Promise.resolve(users.filter((user) => !granted.has(`${user}:${achievementId}`)));
    },
    grant: (achievementId, userIds) => {
      userIds.forEach((user) => granted.add(`${user}:${achievementId}`));
      return Promise.resolve(userIds.length);
    },
  };
  return { repository, granted, calls };
}

describe('AchievementGrantsService.grantEarned', () => {
  it('CA12: rodar duas vezes concede uma vez só e não retira o que já foi concedido', async () => {
    const eligible: Eligibility = { FIRST_ALBUM: ['bruno'] };
    const { repository, granted } = memoryRepository(eligible);
    const service = new AchievementGrantsService(repository, () => NOW);

    const first = await service.grantEarned();
    eligible.FIRST_ALBUM = [];
    const second = await service.grantEarned();

    expect([first, second]).toEqual([1, 0]);
    expect([...granted]).toEqual(['bruno:a1']);
  });

  it('CA13: concede cada conquista atingida e soma o total concedido', async () => {
    const { repository, granted } = memoryRepository({
      HUNDRED_CARDS: ['carla'],
      FIRST_GROUP: ['carla'],
      VETERAN: ['carla'],
    });

    const total = await new AchievementGrantsService(repository, () => NOW).grantEarned();

    expect(total).toBe(3);
    expect([...granted].sort()).toEqual(['carla:a3', 'carla:a4', 'carla:a5']);
  });

  it('confere as cinco regras com o mesmo instante e ignora conquista sem regra', async () => {
    const catalog = [...CATALOG, { id: 'a6', name: 'Sem regra' }];
    const { repository, calls } = memoryRepository({}, catalog);

    await new AchievementGrantsService(repository, () => NOW).grantEarned();

    expect(calls.map(({ criterion }) => criterion)).toEqual([
      'FIRST_ALBUM',
      'COMPLETE_ALBUM',
      'HUNDRED_CARDS',
      'FIRST_GROUP',
      'VETERAN',
    ]);
    expect(calls.every(({ now }) => now === NOW)).toBe(true);
  });

  it('usa a hora atual quando nenhum relógio é injetado', async () => {
    const { repository, calls } = memoryRepository({});

    await new AchievementGrantsService(repository).grantEarned();

    expect(Math.abs((calls[0]?.now.getTime() ?? 0) - Date.now())).toBeLessThan(5_000);
  });
});

describe('oneYearBefore', () => {
  it('CA13: um ano antes, no mesmo dia e hora', () => {
    expect(oneYearBefore(NOW).toISOString()).toBe('2025-12-01T03:00:00.000Z');
  });
});
