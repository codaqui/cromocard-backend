import type { ScheduledTask, schedule } from 'node-cron';
import { describe, expect, it, vi } from 'vitest';

import {
  GRANT_ACHIEVEMENTS_SCHEDULE,
  grantAchievements,
  scheduleGrantAchievements,
} from './grant-achievements.job';
import type { JobLogger } from './lift-expired-suspensions.job';

function fakeLogger() {
  return { info: vi.fn<JobLogger['info']>(), error: vi.fn<JobLogger['error']>() };
}

const ticks = (...values: number[]) => {
  const queue = [...values];
  return () => queue.shift() ?? 0;
};

describe('grant-achievements job (ADR-091)', () => {
  it('R13: registra o início, as conquistas concedidas e a duração', async () => {
    const logger = fakeLogger();

    await grantAchievements({ grantEarned: () => Promise.resolve(4) }, logger, ticks(1_000, 1_250));

    expect(logger.info).toHaveBeenNthCalledWith(1, {}, 'Concessão das conquistas iniciada');
    expect(logger.info).toHaveBeenNthCalledWith(
      2,
      { granted: 4, durationMs: 250 },
      'Concessão das conquistas concluída',
    );
  });

  it('registra o erro e a duração sem derrubar o processo', async () => {
    const logger = fakeLogger();
    const failure = new Error('banco fora do ar');

    await grantAchievements({ grantEarned: () => Promise.reject(failure) }, logger, ticks(10, 40));

    expect(logger.error).toHaveBeenCalledWith(
      { err: failure, durationMs: 30 },
      'Falha ao conceder as conquistas',
    );
  });

  it('agenda a concessão uma vez por dia, às 3h no fuso de Brasília', async () => {
    const logger = fakeLogger();
    const granter = { grantEarned: vi.fn(() => Promise.resolve(0)) };
    const scheduleTask = vi.fn<typeof schedule>(() => ({}) as ScheduledTask);

    scheduleGrantAchievements(granter, logger, scheduleTask);

    expect(GRANT_ACHIEVEMENTS_SCHEDULE).toBe('0 3 * * *');
    expect(scheduleTask).toHaveBeenCalledWith(GRANT_ACHIEVEMENTS_SCHEDULE, expect.any(Function), {
      timezone: 'America/Sao_Paulo',
    });
    const runJob = scheduleTask.mock.calls[0]?.[1] as () => Promise<void>;
    await runJob();
    expect(granter.grantEarned).toHaveBeenCalledOnce();
  });
});
