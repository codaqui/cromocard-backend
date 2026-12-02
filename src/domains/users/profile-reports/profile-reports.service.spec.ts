import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ProfileNotFoundError } from '@/domains/users/public-profile/public-profile.errors';
import type { Transaction, TransactionRunner } from '@/lib/transaction';

import { CannotReportSelfError, ProfileReportAlreadyPendingError } from './profile-reports.errors';
import type { ProfileReportsRepository } from './profile-reports.repository';
import { ProfileReportsService } from './profile-reports.service';

const GABRIEL = 'gabriel';
const TIAGO = 'tiago';
const TX = { tx: true } as unknown as Transaction;
const input = { reason: 'Tentativa de golpe' as const, description: 'Pediu Pix por fora.' };

let repository: { [K in keyof ProfileReportsRepository]: ReturnType<typeof vi.fn> };
let service: ProfileReportsService;

beforeEach(() => {
  repository = {
    profileExists: vi.fn().mockResolvedValue(true),
    lockReportPair: vi.fn().mockResolvedValue(undefined),
    hasPendingReport: vi.fn().mockResolvedValue(false),
    createReport: vi.fn().mockResolvedValue('report-1'),
  };
  const runInTransaction = (async (work: (tx: Transaction) => Promise<unknown>) =>
    work(TX)) as TransactionRunner;
  service = new ProfileReportsService(
    repository as unknown as ProfileReportsRepository,
    runInTransaction,
  );
});

describe('ProfileReportsService.report', () => {
  it('CA1: grava a denúncia do perfil como PENDING com motivo e detalhe', async () => {
    await expect(service.report(GABRIEL, TIAGO, input)).resolves.toEqual({
      id: 'report-1',
      status: 'PENDING',
    });
    expect(repository.lockReportPair).toHaveBeenCalledWith(GABRIEL, TIAGO, TX);
    expect(repository.createReport).toHaveBeenCalledWith(
      { reporterId: GABRIEL, targetUserId: TIAGO, ...input },
      TX,
    );
  });

  it('CA6: perfil inexistente ou de conta excluída responde 404 e nada é gravado', async () => {
    repository.profileExists.mockResolvedValue(false);

    await expect(service.report(GABRIEL, TIAGO, input)).rejects.toBeInstanceOf(
      ProfileNotFoundError,
    );
    expect(repository.createReport).not.toHaveBeenCalled();
  });

  it('L2: recusa denunciar o próprio perfil', async () => {
    await expect(service.report(GABRIEL, GABRIEL, input)).rejects.toBeInstanceOf(
      CannotReportSelfError,
    );
    expect(repository.profileExists).not.toHaveBeenCalled();
  });

  it('L3: recusa com 409 quando já há denúncia PENDING do usuário contra o perfil', async () => {
    repository.hasPendingReport.mockResolvedValue(true);

    await expect(service.report(GABRIEL, TIAGO, input)).rejects.toBeInstanceOf(
      ProfileReportAlreadyPendingError,
    );
    expect(repository.createReport).not.toHaveBeenCalled();
  });
});
