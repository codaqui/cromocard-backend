import { z } from '@/lib/zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';
import { warningReasonBodySchema } from '@/shared/validators/reason';

export const ADMIN_ORDER_TABS = [
  'ALL',
  'AWAITING_PAYMENT',
  'PAID',
  'SHIPPED',
  'DELIVERED',
  'COMPLETED',
  'CANCELED',
  'PROBLEM_REPORTED',
] as const;

export const ADMIN_ORDER_PERIODS = ['7', '30', '90', 'all'] as const;

export const ADMIN_ORDERS_PAGE_SIZE = 8;
export const ADMIN_ORDERS_SEARCH_MAX_LENGTH = 100;

export type AdminOrderTab = (typeof ADMIN_ORDER_TABS)[number];
export type AdminOrderPeriod = (typeof ADMIN_ORDER_PERIODS)[number];

export const listAdminOrdersQuerySchema = paginationQuerySchema.extend({
  tab: z.enum(ADMIN_ORDER_TABS).default('ALL'),
  period: z.enum(ADMIN_ORDER_PERIODS).default('30'),
  q: z
    .string()
    .trim()
    .max(ADMIN_ORDERS_SEARCH_MAX_LENGTH)
    .optional()
    .transform((q) => q || undefined),
  pageSize: z.coerce.number().int().min(1).max(100).default(ADMIN_ORDERS_PAGE_SIZE),
});

export const adminOrderIdParamSchema = z.object({ id: z.uuid() });

export const cancelAdminOrderSchema = warningReasonBodySchema;

export type ListAdminOrdersQuery = z.infer<typeof listAdminOrdersQuerySchema>;
export type CancelAdminOrderBody = z.infer<typeof cancelAdminOrderSchema>;
