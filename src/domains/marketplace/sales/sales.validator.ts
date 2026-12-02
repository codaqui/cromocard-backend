import { z } from '@/lib/zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';

export const SALES_TABS = ['PAID', 'SHIPPED', 'DELIVERED', 'CANCELED'] as const;
export type SalesTab = (typeof SALES_TABS)[number];

export const listSalesQuerySchema = paginationQuerySchema.extend({
  tab: z.enum(SALES_TABS).default('PAID'),
  period: z.enum(['7', '30', '90']).default('30').transform(Number),
});

export type ListSalesQuery = z.infer<typeof listSalesQuerySchema>;

export const saleIdParamSchema = z.object({ id: z.uuid() });

export const purchaseLabelSchema = z.object({
  agencyId: z.string().trim().min(1).max(20).optional(),
});

export type PurchaseLabelBody = z.infer<typeof purchaseLabelSchema>;
