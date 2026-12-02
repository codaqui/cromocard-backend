import { describe, expect, it, vi } from 'vitest';

import type { Transaction } from '@/lib/transaction';

import { hasPendingReport, lockReportPair, ReportAlreadyPendingError } from './pending-report';

function transactionWith(found: { id: string } | null) {
  const findFirst = vi.fn().mockResolvedValue(found);
  const $executeRaw = vi.fn().mockResolvedValue(1);
  return {
    tx: { report: { findFirst }, $executeRaw } as unknown as Transaction,
    findFirst,
    $executeRaw,
  };
}

describe('hasPendingReport', () => {
  it('procura denúncia PENDING ativa do denunciante contra o alvo e o tipo', async () => {
    const { tx, findFirst } = transactionWith({ id: 'report-1' });

    await expect(
      hasPendingReport({ reporterId: 'gabriel', targetUserId: 'tiago' }, 'PROFILE', tx),
    ).resolves.toBe(true);
    expect(findFirst).toHaveBeenCalledWith({
      where: {
        reporterId: 'gabriel',
        targetUserId: 'tiago',
        targetType: 'PROFILE',
        status: 'PENDING',
        deletedAt: null,
      },
      select: { id: true },
    });
  });

  it('responde false quando não há denúncia pendente', async () => {
    const { tx } = transactionWith(null);

    await expect(
      hasPendingReport({ reporterId: 'gabriel', targetUserId: 'tiago' }, 'USER', tx),
    ).resolves.toBe(false);
  });
});

describe('lockReportPair', () => {
  it('trava o par denunciante e alvo dentro do escopo informado', async () => {
    const { tx, $executeRaw } = transactionWith(null);

    await lockReportPair('profile-report', { reporterId: 'gabriel', targetUserId: 'tiago' }, tx);

    expect($executeRaw).toHaveBeenCalledTimes(1);
    expect($executeRaw.mock.calls[0]?.[1]).toBe('profile-report:gabriel:tiago');
  });
});

describe('ReportAlreadyPendingError', () => {
  it('responde 409 com o código e a mensagem recebida', () => {
    const error = new ReportAlreadyPendingError('Você já denunciou.');

    expect(error).toMatchObject({
      statusCode: 409,
      code: 'REPORT_ALREADY_PENDING',
      message: 'Você já denunciou.',
    });
  });
});
