import { describe, expect, it } from 'vitest';

import { AchievementNotFoundError, ProfileNotFoundError } from './achievements.errors';
import type { AchievementRecord, AchievementsRepository } from './achievements.repository';
import { AchievementsService } from './achievements.service';

const GABRIEL = 'user-gabriel';
const TIAGO = 'user-tiago';
const BLOCKED = 'user-blocked';

interface CatalogItem {
  id: string;
  name: string;
  deleted?: boolean;
}

interface Earned {
  userId: string;
  achievementId: string;
  at: string;
  deleted?: boolean;
}

const CATALOG: CatalogItem[] = [
  { id: 'a1', name: 'Primeiro álbum' },
  { id: 'a2', name: 'Álbum completo' },
  { id: 'a3', name: '100 cartas' },
  { id: 'a4', name: 'Primeiro grupo' },
  { id: 'a5', name: 'Veterano' },
];

const EARNED: Earned[] = [
  { userId: GABRIEL, achievementId: 'a1', at: '2026-10-20T10:00:00.000Z' },
  { userId: GABRIEL, achievementId: 'a2', at: '2026-11-10T10:00:00.000Z' },
  { userId: GABRIEL, achievementId: 'a3', at: '2026-11-22T10:00:00.000Z' },
  { userId: GABRIEL, achievementId: 'a4', at: '2026-11-25T10:00:00.000Z', deleted: true },
  { userId: TIAGO, achievementId: 'a1', at: '2026-09-01T10:00:00.000Z' },
];

function memoryRepository(catalog = CATALOG, earned = EARNED): AchievementsRepository {
  const obtainedAt = (userId: string, achievementId: string) => {
    const row = earned.find(
      (item) => item.userId === userId && item.achievementId === achievementId && !item.deleted,
    );
    return row ? new Date(row.at) : null;
  };
  const toRecord = (userId: string) => (item: CatalogItem) =>
    ({
      id: item.id,
      name: item.name,
      description: `Descrição de ${item.name}`,
      iconUrl: '🏁',
      criteria: `Critério de ${item.name}`,
      obtainedAt: obtainedAt(userId, item.id),
    }) satisfies AchievementRecord;
  const active = () => catalog.filter((item) => !item.deleted);
  return {
    listFor: (userId) => Promise.resolve(active().map(toRecord(userId))),
    findFor: (userId, id) => {
      const item = active().find((candidate) => candidate.id === id);
      return Promise.resolve(item ? toRecord(userId)(item) : null);
    },
    isActiveProfile: (userId) => Promise.resolve(userId !== BLOCKED),
  };
}

const service = new AchievementsService(memoryRepository());

describe('AchievementsService — vitrine do próprio perfil', () => {
  it('CA1 e CA11: lista as cinco na ordem, com a data das 3 obtidas e as outras sem data', async () => {
    const achievements = await service.listMine(GABRIEL);

    expect(achievements.map(({ name, obtainedAt }) => [name, obtainedAt])).toEqual([
      ['Primeiro álbum', '2026-10-20T10:00:00.000Z'],
      ['Álbum completo', '2026-11-10T10:00:00.000Z'],
      ['100 cartas', '2026-11-22T10:00:00.000Z'],
      ['Primeiro grupo', null],
      ['Veterano', null],
    ]);
    expect(achievements[0]).toEqual({
      id: 'a1',
      name: 'Primeiro álbum',
      description: 'Descrição de Primeiro álbum',
      iconUrl: '🏁',
      obtainedAt: '2026-10-20T10:00:00.000Z',
    });
  });

  it('CA6: a conquista com a linha excluída aparece como não obtida', async () => {
    const achievements = await service.listMine(GABRIEL);

    expect(achievements.find(({ id }) => id === 'a4')?.obtainedAt).toBeNull();
  });

  it('CA16: conquista excluída do catálogo some da vitrine', async () => {
    const catalog = CATALOG.map((item) => (item.id === 'a5' ? { ...item, deleted: true } : item));
    const withoutVeteran = new AchievementsService(memoryRepository(catalog));

    const achievements = await withoutVeteran.listMine(GABRIEL);

    expect(achievements).toHaveLength(4);
    expect(achievements.filter(({ obtainedAt }) => obtainedAt !== null)).toHaveLength(3);
  });

  it('CA3: o detalhe traz o critério e a data, ou data nula se ainda não obtida', async () => {
    const obtained = await service.getMine(GABRIEL, 'a2');
    const missing = await service.getMine(GABRIEL, 'a5');

    expect(obtained).toMatchObject({
      name: 'Álbum completo',
      criteria: 'Critério de Álbum completo',
      obtainedAt: '2026-11-10T10:00:00.000Z',
    });
    expect(missing).toMatchObject({ name: 'Veterano', obtainedAt: null });
  });

  it('CA5: detalhe de conquista excluída do catálogo responde ACHIEVEMENT_NOT_FOUND', async () => {
    const catalog = CATALOG.map((item) => (item.id === 'a2' ? { ...item, deleted: true } : item));
    const afterDeletion = new AchievementsService(memoryRepository(catalog));

    await expect(afterDeletion.getMine(GABRIEL, 'a2')).rejects.toBeInstanceOf(
      AchievementNotFoundError,
    );
  });
});

describe('AchievementsService — vitrine do perfil público', () => {
  it('CA2: mostra só as obtidas', async () => {
    const achievements = await service.listPublic(GABRIEL);

    expect(achievements.map(({ name }) => name)).toEqual([
      'Primeiro álbum',
      'Álbum completo',
      '100 cartas',
    ]);
  });

  it('CA14: sem conquistas obtidas, a lista vem vazia', async () => {
    await expect(service.listPublic('user-sem-conquistas')).resolves.toEqual([]);
  });

  it('CA8: perfil inexistente, excluído, suspenso ou bloqueado responde PROFILE_NOT_FOUND', async () => {
    await expect(service.listPublic(BLOCKED)).rejects.toBeInstanceOf(ProfileNotFoundError);
    await expect(service.getPublic(BLOCKED, 'a1')).rejects.toBeInstanceOf(ProfileNotFoundError);
  });

  it('CA3: o detalhe público de uma conquista obtida traz o critério', async () => {
    const detail = await service.getPublic(TIAGO, 'a1');

    expect(detail).toMatchObject({
      name: 'Primeiro álbum',
      criteria: 'Critério de Primeiro álbum',
    });
  });

  it('CA5: o detalhe público de conquista não obtida ou excluída responde ACHIEVEMENT_NOT_FOUND', async () => {
    await expect(service.getPublic(TIAGO, 'a2')).rejects.toBeInstanceOf(AchievementNotFoundError);
    await expect(service.getPublic(TIAGO, 'inexistente')).rejects.toBeInstanceOf(
      AchievementNotFoundError,
    );
  });
});
