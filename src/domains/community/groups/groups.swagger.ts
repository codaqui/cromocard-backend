import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { z } from '@/lib/zod';

import { groupParamsSchema, listGroupsQuerySchema } from './groups.validator';

const PATH = '/groups';
const tags = ['Comunidade - Grupos'];
const security = [{ bearerAuth: [] }];
const guarded = {
  401: { description: 'Autenticação necessária' },
  403: { description: 'FORBIDDEN: o administrador da plataforma não usa os grupos' },
};
const notFound = { 404: { description: 'GROUP_NOT_FOUND: inexistente, excluído ou suspenso' } };
const invalid = { 400: { description: 'VALIDATION_ERROR: parâmetro inválido' } };
const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });

const count = z.number().int().min(0);
const positive = z.number().int().min(1);
const meta = z.object({ page: positive, pageSize: positive, total: count, totalPages: count });
const groupCard = z.object({
  id: z.uuid(),
  name: z.string().openapi({ example: 'Mestres Pokémon' }),
  description: z.string().nullable(),
  coverImageUrl: z.string().nullable(),
  accessType: z.enum(['OPEN', 'CLOSED']),
  memberCount: count,
  myRole: z.enum(['MEMBER', 'ADMIN']).nullable(),
  myJoinRequest: z
    .object({ status: z.enum(['PENDING', 'APPROVED', 'REJECTED']), createdAt: z.iso.datetime() })
    .nullable(),
});
const groupDetail = groupCard.extend({
  createdAt: z.iso.datetime(),
  admins: z.array(z.object({ id: z.uuid(), name: z.string() })),
});
const joinResult = z.object({
  groupId: z.uuid(),
  result: z.enum(['MEMBER', 'PENDING']),
  requestId: z.uuid().optional(),
});
const target = { tags, security, request: { params: groupParamsSchema } };

const paths: RouteConfig[] = [
  {
    method: 'get',
    path: PATH,
    tags,
    security,
    summary: 'Lista os grupos visíveis com busca, aba e ordem "Mais ativos" (CCD039)',
    request: { query: listGroupsQuerySchema },
    responses: {
      200: { description: 'Lista paginada', ...json(z.object({ data: z.array(groupCard), meta })) },
      ...invalid,
      ...guarded,
    },
  },
  {
    method: 'get',
    path: `${PATH}/{id}`,
    ...target,
    summary: 'Mostra o grupo antes de entrar, com os administradores (CCD039)',
    responses: {
      200: { description: 'Grupo', ...json(z.object({ data: groupDetail })) },
      ...invalid,
      ...guarded,
      ...notFound,
    },
  },
  {
    method: 'post',
    path: `${PATH}/{id}/join`,
    ...target,
    summary: 'Entra no grupo aberto ou solicita entrada no fechado (CCD039)',
    responses: {
      200: { description: 'Entrou como membro', ...json(z.object({ data: joinResult })) },
      201: { description: 'Solicitação criada', ...json(z.object({ data: joinResult })) },
      ...invalid,
      ...guarded,
      ...notFound,
      409: { description: 'ALREADY_MEMBER ou JOIN_REQUEST_PENDING' },
    },
  },
];

export function registerGroupsDocs(registry: OpenAPIRegistry): void {
  paths.forEach((path) => registry.registerPath(path));
}
