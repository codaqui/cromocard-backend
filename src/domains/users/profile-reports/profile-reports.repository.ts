import type { PrismaClient } from '@/generated/prisma/client';
import { ReportTargetType } from '@/generated/prisma/enums';
import type { Transaction } from '@/lib/transaction';
import { hasPendingReport, lockReportPair } from '@/shared/reports/pending-report';
import { notDeleted } from '@/shared/utils/soft-delete';

import type { ProfileReportReason } from './profile-reports.validator';

export interface NewProfileReport {
  reporterId: string;
  targetUserId: string;
  reason: ProfileReportReason;
  description?: string;
}

export interface ProfileReportsRepository {
  profileExists(userId: string): Promise<boolean>;
  lockReportPair(reporterId: string, targetUserId: string, tx: Transaction): Promise<void>;
  hasPendingReport(reporterId: string, targetUserId: string, tx: Transaction): Promise<boolean>;
  createReport(report: NewProfileReport, tx: Transaction): Promise<string>;
}

export class PrismaProfileReportsRepository implements ProfileReportsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async profileExists(userId: string): Promise<boolean> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, ...notDeleted },
      select: { id: true },
    });
    return user !== null;
  }

  async lockReportPair(reporterId: string, targetUserId: string, tx: Transaction): Promise<void> {
    await lockReportPair('profile-report', { reporterId, targetUserId }, tx);
  }

  hasPendingReport(reporterId: string, targetUserId: string, tx: Transaction): Promise<boolean> {
    return hasPendingReport({ reporterId, targetUserId }, ReportTargetType.PROFILE, tx);
  }

  async createReport(report: NewProfileReport, tx: Transaction): Promise<string> {
    const created = await tx.report.create({
      data: { ...report, targetType: ReportTargetType.PROFILE },
      select: { id: true },
    });
    return created.id;
  }
}
