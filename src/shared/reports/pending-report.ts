import { ReportStatus, type ReportTargetType } from '@/generated/prisma/enums';
import type { Transaction } from '@/lib/transaction';
import { ConflictError } from '@/shared/errors/http-errors';
import { notDeleted } from '@/shared/utils/soft-delete';

export interface ReportPair {
  reporterId: string;
  targetUserId: string;
}

export class ReportAlreadyPendingError extends ConflictError {
  constructor(message: string) {
    super(message, 'REPORT_ALREADY_PENDING');
  }
}

export async function lockReportPair(
  scope: string,
  { reporterId, targetUserId }: ReportPair,
  tx: Transaction,
): Promise<void> {
  const pair = `${scope}:${reporterId}:${targetUserId}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${pair}))`;
}

export async function hasPendingReport(
  pair: ReportPair,
  targetType: ReportTargetType,
  tx: Transaction,
): Promise<boolean> {
  const found = await tx.report.findFirst({
    where: { ...pair, targetType, status: ReportStatus.PENDING, ...notDeleted },
    select: { id: true },
  });
  return found !== null;
}
