import { schedule, type ScheduledTask } from 'node-cron';

import type { JobLogger } from './lift-expired-suspensions.job';

export const GRANT_ACHIEVEMENTS_SCHEDULE = '0 3 * * *';
const TIMEZONE = 'America/Sao_Paulo';

export interface AchievementGranter {
  grantEarned(): Promise<number>;
}

export async function grantAchievements(
  granter: AchievementGranter,
  logger: JobLogger,
  clock: () => number = Date.now,
): Promise<void> {
  const startedAt = clock();
  logger.info({}, 'Concessão das conquistas iniciada');
  try {
    const granted = await granter.grantEarned();
    logger.info({ granted, durationMs: clock() - startedAt }, 'Concessão das conquistas concluída');
  } catch (error) {
    logger.error(
      { err: error, durationMs: clock() - startedAt },
      'Falha ao conceder as conquistas',
    );
  }
}

export function scheduleGrantAchievements(
  granter: AchievementGranter,
  logger: JobLogger,
  scheduleTask: typeof schedule = schedule,
): ScheduledTask {
  return scheduleTask(GRANT_ACHIEVEMENTS_SCHEDULE, () => grantAchievements(granter, logger), {
    timezone: TIMEZONE,
  });
}
