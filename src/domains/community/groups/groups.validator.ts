import { z } from '@/lib/zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';

import { GROUP_SORTS, GROUP_TABS } from './groups.types';

export const listGroupsQuerySchema = paginationQuerySchema.extend({
  search: z.string().trim().min(2).max(120).optional(),
  tab: z.enum(GROUP_TABS).default('ALL'),
  sort: z.enum(GROUP_SORTS).default('MOST_ACTIVE'),
});

export const groupParamsSchema = z.object({ id: z.uuid({ error: 'Identificador inválido.' }) });

const groupFields = {
  name: z
    .string({ error: 'Informe o nome do grupo.' })
    .trim()
    .min(1, { error: 'Informe o nome do grupo.' })
    .max(120, { error: 'O nome do grupo tem até 120 caracteres.' }),
  description: z.string().trim().max(1000).nullable().optional(),
  coverImageUrl: z.url().max(255).nullable().optional(),
  accessType: z.enum(['OPEN', 'CLOSED'], { error: 'Escolha o tipo de acesso.' }),
};

export const createGroupSchema = z.object(groupFields);

export const updateGroupSchema = z
  .object(groupFields)
  .partial()
  .refine((changes) => Object.keys(changes).length > 0, { error: 'Informe ao menos um campo.' });

const uuid = (label: string) => z.uuid({ error: 'Identificador ' + label + ' inválido.' });

export const memberParamsSchema = groupParamsSchema.extend({ userId: uuid('do membro') });
export const joinRequestParamsSchema = groupParamsSchema.extend({
  requestId: uuid('da solicitação'),
});
export const messageParamsSchema = groupParamsSchema.extend({ messageId: uuid('da mensagem') });

export const listMembersQuerySchema = paginationQuerySchema.extend({
  search: z.string().trim().min(1).max(60).optional(),
});

export const changeMemberRoleSchema = z.object({
  role: z.enum(['MEMBER', 'ADMIN'], { error: 'Escolha administrador ou membro.' }),
});

export const pinMessageSchema = z.object({
  pinned: z.boolean({ error: 'Informe se a mensagem fica fixada.' }),
});

export type CreateGroupInput = z.infer<typeof createGroupSchema>;
export type UpdateGroupInput = z.infer<typeof updateGroupSchema>;
export type ListMembersQuery = z.infer<typeof listMembersQuerySchema>;
export type ListGroupsQuery = z.infer<typeof listGroupsQuerySchema>;
