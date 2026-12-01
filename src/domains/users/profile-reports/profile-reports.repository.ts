import type { PrismaClient } from '@/generated/prisma/client';
import { ReportStatus, ReportTargetType, UserStatus } from '@/generated/prisma/enums';
import type { Transaction } from '@/lib/transaction';
import { notDeleted } from '@/shared/utils/soft-delete';

import type { ProfileReportReason } from './profile-reports.validator';

export interface NewProfileReport {
  reporterId: string;
  targetUserId: string;
  reason: ProfileReportReason;
  description?: string;
}

export interface ProfileReportsRepository {
  isActiveProfile(userId: string): Promise<boolean>;
  lockReportPair(reporterId: string, targetUserId: string, tx: Transaction): Promise<void>;
  hasPendingReport(reporterId: string, targetUserId: string, tx: Transaction): Promise<boolean>;
  createReport(report: NewProfileReport, tx: Transaction): Promise<string>;
}

export class PrismaProfileReportsRepository implements ProfileReportsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async isActiveProfile(userId: string): Promise<boolean> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, status: UserStatus.ACTIVE, ...notDeleted },
      select: { id: true },
    });
    return user !== null;
  }

  async lockReportPair(reporterId: string, targetUserId: string, tx: Transaction): Promise<void> {
    const pair = `profile-report:${reporterId}:${targetUserId}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${pair}))`;
  }

  async hasPendingReport(
    reporterId: string,
    targetUserId: string,
    tx: Transaction,
  ): Promise<boolean> {
    const found = await tx.report.findFirst({
      where: {
        reporterId,
        targetUserId,
        targetType: ReportTargetType.PROFILE,
        status: ReportStatus.PENDING,
        ...notDeleted,
      },
      select: { id: true },
    });
    return found !== null;
  }

  async createReport(report: NewProfileReport, tx: Transaction): Promise<string> {
    const created = await tx.report.create({
      data: { ...report, targetType: ReportTargetType.PROFILE },
      select: { id: true },
    });
    return created.id;
  }
}
