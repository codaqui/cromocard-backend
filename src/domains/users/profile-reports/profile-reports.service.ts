import { ProfileNotFoundError } from '@/domains/users/public-profile/public-profile.errors';
import type { Transaction, TransactionRunner } from '@/lib/transaction';

import { CannotReportSelfError, ProfileReportAlreadyPendingError } from './profile-reports.errors';
import type { ProfileReportsRepository } from './profile-reports.repository';
import type { ProfileReportInput } from './profile-reports.validator';

export interface CreatedProfileReport {
  id: string;
  status: 'PENDING';
}

export class ProfileReportsService {
  constructor(
    private readonly repository: ProfileReportsRepository,
    private readonly runInTransaction: TransactionRunner,
  ) {}

  async report(
    reporterId: string,
    targetUserId: string,
    input: ProfileReportInput,
  ): Promise<CreatedProfileReport> {
    await this.assertReportable(reporterId, targetUserId);
    const id = await this.runInTransaction(async (tx) => {
      await this.repository.lockReportPair(reporterId, targetUserId, tx);
      await this.assertNoPendingReport(reporterId, targetUserId, tx);
      return this.repository.createReport({ reporterId, targetUserId, ...input }, tx);
    });
    return { id, status: 'PENDING' };
  }

  private async assertReportable(reporterId: string, targetUserId: string): Promise<void> {
    if (reporterId === targetUserId) throw new CannotReportSelfError();
    if (!(await this.repository.profileExists(targetUserId))) throw new ProfileNotFoundError();
  }

  private async assertNoPendingReport(
    reporterId: string,
    targetUserId: string,
    tx: Transaction,
  ): Promise<void> {
    if (await this.repository.hasPendingReport(reporterId, targetUserId, tx)) {
      throw new ProfileReportAlreadyPendingError();
    }
  }
}
