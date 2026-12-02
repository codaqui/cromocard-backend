import { schedule, type ScheduledTask } from 'node-cron';

export const RELEASE_PAYMENTS_SCHEDULE = '0 * * * *';
const TIMEZONE = 'America/Sao_Paulo';

export interface ReleaseCounts {
  released: number;
  failed: number;
  skipped: number;
}

export interface DuePaymentsReleaser {
  releaseDue(): Promise<ReleaseCounts>;
}

export interface JobLogger {
  info(details: object, message: string): void;
  error(details: object, message: string): void;
}

export async function releaseDuePayments(
  releaser: DuePaymentsReleaser,
  logger: JobLogger,
  clock: () => number = Date.now,
): Promise<void> {
  const startedAt = clock();
  logger.info({ job: 'release-payments' }, 'Liberação automática dos pagamentos iniciada');
  try {
    const counts = await releaser.releaseDue();
    const durationMs = clock() - startedAt;
    logger.info({ ...counts, durationMs }, 'Liberação automática dos pagamentos concluída');
  } catch (error) {
    const durationMs = clock() - startedAt;
    logger.error({ err: error, durationMs }, 'Falha na liberação automática dos pagamentos');
  }
}

export function scheduleReleasePayments(
  releaser: DuePaymentsReleaser,
  logger: JobLogger,
  scheduleTask: typeof schedule = schedule,
): ScheduledTask {
  return scheduleTask(RELEASE_PAYMENTS_SCHEDULE, () => releaseDuePayments(releaser, logger), {
    timezone: TIMEZONE,
  });
}
