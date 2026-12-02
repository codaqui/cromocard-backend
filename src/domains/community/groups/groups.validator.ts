import { z } from '@/lib/zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';

import { GROUP_SORTS, GROUP_TABS } from './groups.types';

export const listGroupsQuerySchema = paginationQuerySchema.extend({
  search: z.string().trim().min(2).max(120).optional(),
  tab: z.enum(GROUP_TABS).default('ALL'),
  sort: z.enum(GROUP_SORTS).default('MOST_ACTIVE'),
});

export const groupParamsSchema = z.object({ id: z.uuid({ error: 'Identificador inválido.' }) });

export type ListGroupsQuery = z.infer<typeof listGroupsQuerySchema>;
