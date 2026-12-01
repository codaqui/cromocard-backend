import { ProfileNotFoundError } from '@/domains/users/public-profile/public-profile.errors';
import type { TransactionRunner } from '@/lib/transaction';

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
    if (reporterId === targetUserId) throw new CannotReportSelfError();
    if (!(await this.repository.isActiveProfile(targetUserId))) throw new ProfileNotFoundError();
    const id = await this.runInTransaction(async (tx) => {
      await this.repository.lockReportPair(reporterId, targetUserId, tx);
      if (await this.repository.hasPendingReport(reporterId, targetUserId, tx)) {
        throw new ProfileReportAlreadyPendingError();
      }
      return this.repository.createReport({ reporterId, targetUserId, ...input }, tx);
    });
    return { id, status: 'PENDING' };
  }
}
