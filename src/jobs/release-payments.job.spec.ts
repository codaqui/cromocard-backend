import type { ScheduledTask, schedule } from 'node-cron';
import { describe, expect, it, vi } from 'vitest';

import {
  type JobLogger,
  RELEASE_PAYMENTS_SCHEDULE,
  releaseDuePayments,
  scheduleReleasePayments,
} from './release-payments.job';

function fakeLogger() {
  return { info: vi.fn<JobLogger['info']>(), error: vi.fn<JobLogger['error']>() };
}

const ticking = (...instants: number[]) => {
  const clock = vi.fn<() => number>();
  instants.forEach((instant) => clock.mockReturnValueOnce(instant));
  return clock;
};

describe('release-payments job (CCD110, R8 e R10)', () => {
  it('CA7 e CA9: libera os vencidos e as falhas registradas e registra início, fim, duração e as contagens', async () => {
    const logger = fakeLogger();
    const releaser = {
      releaseDue: () => Promise.resolve({ released: 2, failed: 1, skipped: 0 }),
    };

    await releaseDuePayments(releaser, logger, ticking(1_000, 1_250));

    expect(logger.info.mock.calls).toEqual([
      [{ job: 'release-payments' }, 'Liberação automática dos pagamentos iniciada'],
      [
        { released: 2, failed: 1, skipped: 0, durationMs: 250 },
        'Liberação automática dos pagamentos concluída',
      ],
    ]);
  });

  it('registra o erro com a duração sem derrubar o processo', async () => {
    const logger = fakeLogger();
    const failure = new Error('banco fora do ar');

    await releaseDuePayments(
      { releaseDue: () => Promise.reject(failure) },
      logger,
      ticking(1_000, 1_040),
    );

    expect(logger.error).toHaveBeenCalledWith(
      { err: failure, durationMs: 40 },
      'Falha na liberação automática dos pagamentos',
    );
  });

  it('agenda a liberação de hora em hora, no fuso de Brasília', async () => {
    const logger = fakeLogger();
    const releaser = {
      releaseDue: vi.fn(() => Promise.resolve({ released: 0, failed: 0, skipped: 0 })),
    };
    const scheduleTask = vi.fn<typeof schedule>(() => ({}) as ScheduledTask);

    scheduleReleasePayments(releaser, logger, scheduleTask);

    expect(RELEASE_PAYMENTS_SCHEDULE).toBe('0 * * * *');
    expect(scheduleTask).toHaveBeenCalledWith(RELEASE_PAYMENTS_SCHEDULE, expect.any(Function), {
      timezone: 'America/Sao_Paulo',
    });
    const runJob = scheduleTask.mock.calls[0]?.[1] as () => Promise<void>;
    await runJob();
    expect(releaser.releaseDue).toHaveBeenCalledOnce();
  });
});
