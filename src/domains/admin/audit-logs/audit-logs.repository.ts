import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import type { Transaction } from '@/lib/transaction';
import { toSkipTake } from '@/shared/utils/pagination';
import { notDeleted } from '@/shared/utils/soft-delete';

import {
  AUDIT_LOG_PRESETS,
  parseAuditLogFromDate,
  parseAuditLogToDate,
} from './audit-logs.validator';
import type {
  AuditAction,
  AuditLogDetails,
  AuditLogFilters,
  AuditLogPreset,
  ListAuditLogsQuery,
} from './audit-logs.validator';

const auditLogEntrySelect = {
  id: true,
  adminId: true,
  admin: {
    select: {
      id: true,
      name: true,
    },
  },
  action: true,
  entityType: true,
  entityId: true,
  details: true,
  ipAddress: true,
  createdAt: true,
} satisfies Prisma.AuditLogSelect;

export type AuditLogEntry = Prisma.AuditLogGetPayload<{ select: typeof auditLogEntrySelect }>;

export interface NewAuditLog {
  adminId: string;
  action: AuditAction;
  entityType: string;
  entityId?: string;
  details?: AuditLogDetails;
  ipAddress?: string;
}

export interface AuditLogListResult {
  items: AuditLogEntry[];
  total: number;
}

export interface AuditLogPeriod {
  from: Date;
  to: Date;
}

export interface AuditLogRepository {
  create(auditLog: NewAuditLog, tx?: Transaction): Promise<AuditLogEntry>;
  findMany(filters: ListAuditLogsQuery): Promise<AuditLogListResult>;
  count(filters: AuditLogFilters): Promise<number>;
  findAll(filters: AuditLogFilters): Promise<AuditLogEntry[]>;
  countSince(since: Date): Promise<number>;
  countBetween(period: AuditLogPeriod): Promise<number>;
  findById(id: string): Promise<AuditLogEntry | null>;
}

const ORDER_BY = [
  { createdAt: 'desc' },
  { id: 'desc' },
] satisfies Prisma.AuditLogOrderByWithRelationInput[];

const ROLE_CHANGED_IN_USER_UPDATE: Prisma.AuditLogWhereInput = {
  action: 'USER_UPDATED',
  details: { path: ['changedFields'], array_contains: ['role'] },
};

function presetClause(preset: AuditLogPreset): Prisma.AuditLogWhereInput {
  const byAction = { action: { in: [...AUDIT_LOG_PRESETS[preset]] } };
  return preset === 'ROLE_CHANGES' ? { OR: [byAction, ROLE_CHANGED_IN_USER_UPDATE] } : byAction;
}

function buildActionClause(filters: AuditLogFilters): Prisma.AuditLogWhereInput[] {
  const clauses: Prisma.AuditLogWhereInput[] = [];
  if (filters.action) clauses.push({ action: filters.action });
  if (filters.preset) clauses.push(presetClause(filters.preset));
  return clauses;
}

function buildWhereClause(filters: AuditLogFilters): Prisma.AuditLogWhereInput {
  return {
    ...notDeleted,
    AND: buildActionClause(filters),
    ...(filters.adminId && { adminId: filters.adminId }),
    ...(filters.entityType && { entityType: filters.entityType }),
    ...(filters.entityId && { entityId: filters.entityId }),
    ...(filters.ip && { ipAddress: filters.ip }),
    ...((filters.from || filters.to) && {
      createdAt: {
        ...(filters.from && { gte: parseAuditLogFromDate(filters.from) }),
        ...(filters.to && { lte: parseAuditLogToDate(filters.to) }),
      },
    }),
  };
}

export class PrismaAuditLogRepository implements AuditLogRepository {
  constructor(private readonly prisma: PrismaClient) {}

  create(auditLog: NewAuditLog, tx?: Transaction): Promise<AuditLogEntry> {
    return (tx ?? this.prisma).auditLog.create({ data: auditLog, select: auditLogEntrySelect });
  }

  async findMany(filters: ListAuditLogsQuery): Promise<AuditLogListResult> {
    const where = buildWhereClause(filters);
    const { skip, take } = toSkipTake(filters);

    const [items, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({
        where,
        select: auditLogEntrySelect,
        orderBy: ORDER_BY,
        skip,
        take,
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return { items, total };
  }

  count(filters: AuditLogFilters): Promise<number> {
    return this.prisma.auditLog.count({ where: buildWhereClause(filters) });
  }

  findAll(filters: AuditLogFilters): Promise<AuditLogEntry[]> {
    return this.prisma.auditLog.findMany({
      where: buildWhereClause(filters),
      select: auditLogEntrySelect,
      orderBy: ORDER_BY,
    });
  }

  countSince(since: Date): Promise<number> {
    return this.prisma.auditLog.count({
      where: { createdAt: { gte: since }, ...notDeleted },
    });
  }

  countBetween({ from, to }: AuditLogPeriod): Promise<number> {
    return this.prisma.auditLog.count({
      where: { createdAt: { gte: from, lt: to }, ...notDeleted },
    });
  }

  findById(id: string): Promise<AuditLogEntry | null> {
    return this.prisma.auditLog.findUnique({
      where: { id },
      select: auditLogEntrySelect,
    });
  }
}
