import { z } from '@/lib/zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';
import { reasonSchema } from '@/shared/validators/reason';
import { BRASILIA_TIME_ZONE, DAY_IN_MS, startOfDayIn } from '@/shared/utils/time-zone';

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const AUDIT_ACTIONS = [
  'USER_CREATED',
  'USER_UPDATED',
  'USER_ROLE_UPDATED',
  'USER_WARNED',
  'USER_SUSPENDED',
  'USER_BLOCKED',
  'USER_REACTIVATED',
  'USER_DELETED',
  'USER_SELF_DELETED',
  'USER_ACTIVATION_RESENT',
  'GLOBAL_NOTIFICATION_SENT',
  'GLOBAL_NOTIFICATION_SCHEDULED',
  'GLOBAL_NOTIFICATION_CANCELED',
  'ALBUM_CREATED',
  'ALBUM_UPDATED',
  'ALBUM_DELETED',
  'CARD_CREATED',
  'CARD_UPDATED',
  'CARD_DELETED',
  'CARD_PUBLISHED',
  'CARDS_IMPORTED',
  'CATEGORY_CREATED',
  'CATEGORY_UPDATED',
  'CATEGORY_DELETED',
  'GROUP_WARNED',
  'GROUP_SUSPENDED',
  'GROUP_REACTIVATED',
  'GROUP_DELETED',
  'GROUP_MESSAGE_REMOVED',
  'REPORT_DISMISSED',
  'EXPORT_REPORT',
  'CATALOG_REQUEST_APPROVED',
  'CATALOG_REQUEST_REJECTED',
  'SETTING_UPDATED',
  'DEFAULT_CATEGORIES_UPDATED',
  'SELLER_DOCUMENT_VALIDATED',
  'SELLER_VERIFICATION_APPROVED',
  'SELLER_VERIFICATION_REJECTED',
  'SELLER_VERIFICATION_PENDING_NOTICE_SENT',
  'ORDER_REFUNDED',
  'ORDER_PAYMENT_RELEASED',
  'AUDIT_LOGS_EXPORTED',
] as const;

export const ACTIONS_REQUIRING_REASON: readonly AuditAction[] = [
  'USER_WARNED',
  'USER_SUSPENDED',
  'USER_BLOCKED',
  'USER_DELETED',
  'GROUP_WARNED',
  'GROUP_SUSPENDED',
  'GROUP_REACTIVATED',
  'GROUP_DELETED',
  'GROUP_MESSAGE_REMOVED',
  'REPORT_DISMISSED',
  'CATALOG_REQUEST_REJECTED',
  'SELLER_VERIFICATION_REJECTED',
  'ORDER_REFUNDED',
];

export const recordAuditLogSchema = z
  .object({
    adminId: z.uuid(),
    action: z.enum(AUDIT_ACTIONS),
    entityType: z.string().trim().min(1).max(60),
    entityId: z.uuid().optional(),
    reason: reasonSchema.optional(),
    details: z.record(z.string(), z.json()).optional(),
  })
  .refine(({ action, reason }) => reason || !ACTIONS_REQUIRING_REASON.includes(action), {
    path: ['reason'],
    message: 'Esta ação exige motivo',
  });

export const AUDIT_LOG_PRESETS = {
  BANS: ['USER_SUSPENDED', 'USER_BLOCKED'],
  GROUP_REMOVALS: ['GROUP_DELETED'],
  ROLE_CHANGES: ['USER_ROLE_UPDATED'],
} as const satisfies Record<string, readonly AuditAction[]>;

export type AuditLogPreset = keyof typeof AUDIT_LOG_PRESETS;

export const auditLogFiltersSchema = z.object({
  adminId: z.uuid().optional(),
  action: z.enum(AUDIT_ACTIONS).optional(),
  preset: z.enum(['BANS', 'GROUP_REMOVALS', 'ROLE_CHANGES']).optional(),
  entityType: z.string().trim().min(1).max(60).optional(),
  entityId: z.uuid().optional(),
  ip: z.string().trim().min(1).max(45).optional(),
  from: z.iso.datetime({ offset: true }).or(z.iso.date()).optional(),
  to: z.iso.datetime({ offset: true }).or(z.iso.date()).optional(),
});

export const listAuditLogsQuerySchema = paginationQuerySchema.extend(auditLogFiltersSchema.shape);

export const auditLogIdParamSchema = z.object({
  id: z.uuid(),
});

export function parseAuditLogFromDate(value: string): Date {
  if (DATE_ONLY_PATTERN.test(value)) {
    return startOfDayIn(new Date(`${value}T12:00:00Z`), BRASILIA_TIME_ZONE);
  }
  return new Date(value);
}

export function parseAuditLogToDate(value: string): Date {
  if (DATE_ONLY_PATTERN.test(value)) {
    const start = startOfDayIn(new Date(`${value}T12:00:00Z`), BRASILIA_TIME_ZONE);
    return new Date(start.getTime() + DAY_IN_MS - 1);
  }
  return new Date(value);
}

export type AuditAction = (typeof AUDIT_ACTIONS)[number];
export type RecordAuditLogInput = z.input<typeof recordAuditLogSchema>;
export type AuditLogDetails = NonNullable<z.infer<typeof recordAuditLogSchema>['details']>;
export type ListAuditLogsQuery = z.infer<typeof listAuditLogsQuerySchema>;
export type AuditLogFilters = z.infer<typeof auditLogFiltersSchema>;
