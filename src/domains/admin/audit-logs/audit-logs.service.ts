import type { Transaction } from '@/lib/transaction';
import { currentIpAddress } from '@/shared/middlewares/request-context';
import type { FileDownload } from '@/shared/utils/http-response';
import { buildPaginationMeta, type PaginationMeta } from '@/shared/utils/pagination';
import { DAY_IN_MS } from '@/shared/utils/time-zone';

import { renderAuditLogsCsv } from './audit-logs.csv';
import {
  AuditLogNotFoundError,
  InvalidAuditLogError,
  NoAuditLogsToExportError,
  TooManyAuditLogsToExportError,
} from './audit-logs.errors';
import type { AuditLogEntry, AuditLogRepository } from './audit-logs.repository';
import {
  type AuditLogDetails,
  type AuditLogFilters,
  type ListAuditLogsQuery,
  type RecordAuditLogInput,
  recordAuditLogSchema,
} from './audit-logs.validator';

const SUMMARY_DAYS = 30;
const THIRTY_DAYS_IN_MS = SUMMARY_DAYS * DAY_IN_MS;
export const EXPORT_LIMIT = 10_000;

export interface AuditLogListItem {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  reason: string | null;
  ipAddress: string | null;
  admin: {
    id: string;
    name: string;
  };
  createdAt: Date;
}

export interface AuditLogListMeta extends PaginationMeta {
  last30Days: number;
}

export interface AuditLogListResponse {
  items: AuditLogListItem[];
  meta: AuditLogListMeta;
}

export interface AuditLogSummary {
  total30d: number;
  variation: number | null;
  dailyAverage: number;
}

export interface AuditLogExport extends FileDownload {
  total: number;
}

function buildDetails(
  details: AuditLogDetails | undefined,
  reason: string | undefined,
): AuditLogDetails | undefined {
  if (reason === undefined) return details;
  return { ...details, reason };
}

function extractReason(details: unknown): string | null {
  if (!details || typeof details !== 'object' || !('reason' in details)) {
    return null;
  }

  const reason = (details as { reason?: unknown }).reason;
  return typeof reason === 'string' ? reason : null;
}

function toListItem(entry: AuditLogEntry): AuditLogListItem {
  return {
    id: entry.id,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    reason: extractReason(entry.details),
    ipAddress: entry.ipAddress,
    admin: entry.admin,
    createdAt: entry.createdAt,
  };
}

function roundToOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

function percentVariation(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return roundToOneDecimal(((current - previous) / previous) * 100);
}

function definedFilters(filters: AuditLogFilters): AuditLogDetails {
  return Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== undefined));
}

export class AuditLogService {
  constructor(private readonly auditLogRepository: AuditLogRepository) {}

  async record(input: RecordAuditLogInput, tx?: Transaction): Promise<AuditLogEntry> {
    const parsed = recordAuditLogSchema.safeParse(input);
    if (!parsed.success) {
      throw new InvalidAuditLogError(parsed.error.issues);
    }

    const { adminId, action, entityType, entityId, reason, details } = parsed.data;

    return this.auditLogRepository.create(
      {
        adminId,
        action,
        entityType,
        entityId,
        details: buildDetails(details, reason),
        ipAddress: currentIpAddress(),
      },
      tx,
    );
  }

  async list(filters: ListAuditLogsQuery): Promise<AuditLogListResponse> {
    const thirtyDaysAgo = new Date(Date.now() - THIRTY_DAYS_IN_MS);

    const [{ items, total }, last30Days] = await Promise.all([
      this.auditLogRepository.findMany(filters),
      this.auditLogRepository.countSince(thirtyDaysAgo),
    ]);

    return {
      items: items.map(toListItem),
      meta: {
        ...buildPaginationMeta(filters, total),
        last30Days,
      },
    };
  }

  async summary(now = new Date()): Promise<AuditLogSummary> {
    const thirtyDaysAgo = new Date(now.getTime() - THIRTY_DAYS_IN_MS);
    const sixtyDaysAgo = new Date(thirtyDaysAgo.getTime() - THIRTY_DAYS_IN_MS);

    const [total30d, previous30d] = await Promise.all([
      this.auditLogRepository.countBetween({ from: thirtyDaysAgo, to: now }),
      this.auditLogRepository.countBetween({ from: sixtyDaysAgo, to: thirtyDaysAgo }),
    ]);

    return {
      total30d,
      variation: percentVariation(total30d, previous30d),
      dailyAverage: roundToOneDecimal(total30d / SUMMARY_DAYS),
    };
  }

  async export(filters: AuditLogFilters, adminId: string): Promise<AuditLogExport> {
    await this.ensureExportable(filters);

    const entries = await this.auditLogRepository.findAll(filters);
    const file = await renderAuditLogsCsv(entries.map(toListItem), new Date());

    await this.record({
      adminId,
      action: 'AUDIT_LOGS_EXPORTED',
      entityType: 'AUDIT_LOG',
      details: { filters: definedFilters(filters), total: entries.length },
    });

    return { ...file, total: entries.length };
  }

  async getById(id: string): Promise<AuditLogEntry> {
    const entry = await this.auditLogRepository.findById(id);
    if (!entry) {
      throw new AuditLogNotFoundError();
    }
    return entry;
  }

  private async ensureExportable(filters: AuditLogFilters): Promise<void> {
    const total = await this.auditLogRepository.count(filters);
    if (total === 0) throw new NoAuditLogsToExportError();
    if (total > EXPORT_LIMIT) throw new TooManyAuditLogsToExportError(EXPORT_LIMIT);
  }
}
