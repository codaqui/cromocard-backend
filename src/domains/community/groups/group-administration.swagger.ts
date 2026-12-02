import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { z } from '@/lib/zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';

import {
  changeMemberRoleSchema,
  createGroupSchema,
  groupParamsSchema,
  joinRequestParamsSchema,
  listMembersQuerySchema,
  memberParamsSchema,
  messageParamsSchema,
  pinMessageSchema,
  updateGroupSchema,
} from './groups.validator';

const PATH = '/groups';
const tags = ['Comunidade - Administração do grupo'];
const security = [{ bearerAuth: [] }];
const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
const body = (schema: z.ZodType) => ({ body: json(schema) });
const errors = {
  400: { description: 'VALIDATION_ERROR' },
  401: { description: 'Autenticação necessária' },
  403: { description: 'NOT_GROUP_ADMIN ou NOT_GROUP_MEMBER' },
  404: { description: 'GROUP_NOT_FOUND' },
};
const meta = z.object({
  page: z.number(),
  pageSize: z.number(),
  total: z.number(),
  totalPages: z.number(),
});

const group = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  coverImageUrl: z.string().nullable(),
  accessType: z.enum(['OPEN', 'CLOSED']),
  status: z.enum(['ACTIVE', 'SUSPENDED']),
  createdAt: z.iso.datetime(),
});
const joinRequest = z.object({
  id: z.uuid(),
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED']),
  createdAt: z.iso.datetime(),
  reviewedAt: z.iso.datetime().nullable(),
  user: z.object({
    id: z.uuid(),
    name: z.string(),
    username: z.string().nullable(),
    city: z.string().nullable(),
    avatarUrl: z.string().nullable(),
  }),
});
const member = z.object({
  userId: z.uuid(),
  name: z.string(),
  username: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  role: z.enum(['MEMBER', 'ADMIN']),
  joinedAt: z.iso.datetime(),
});
const pinned = z.object({
  id: z.uuid(),
  pinned: z.boolean(),
  pinnedAt: z.iso.datetime().nullable(),
  pinnedBy: z.object({ id: z.uuid(), name: z.string() }).nullable(),
});

const data = (schema: z.ZodType) => json(z.object({ data: schema }));
const page = (schema: z.ZodType) => json(z.object({ data: z.array(schema), meta }));

const route = (config: Omit<RouteConfig, 'tags' | 'security'>): RouteConfig => ({
  tags,
  security,
  ...config,
  responses: { ...errors, ...config.responses },
});

const paths: RouteConfig[] = [
  route({
    method: 'post',
    path: PATH,
    summary: 'Cria o grupo com o criador como administrador (CCD043)',
    request: body(createGroupSchema),
    responses: { 201: { description: 'Grupo criado', ...data(group) } },
  }),
  route({
    method: 'patch',
    path: `${PATH}/{id}`,
    summary: 'Edita nome, descrição, capa e tipo de acesso (CCD043)',
    request: { params: groupParamsSchema, ...body(updateGroupSchema) },
    responses: { 200: { description: 'Grupo editado', ...data(group) } },
  }),
  route({
    method: 'delete',
    path: `${PATH}/{id}`,
    summary: 'Exclui o grupo (soft delete) (CCD043)',
    request: { params: groupParamsSchema },
    responses: { 204: { description: 'Grupo excluído' } },
  }),
  route({
    method: 'get',
    path: `${PATH}/{id}/join-requests`,
    summary: 'Lista as solicitações pendentes, da mais antiga à mais nova (CCD043)',
    request: { params: groupParamsSchema, query: paginationQuerySchema },
    responses: { 200: { description: 'Solicitações', ...page(joinRequest) } },
  }),
  route({
    method: 'post',
    path: `${PATH}/{id}/join-requests/{requestId}/approve`,
    summary: 'Aprova a solicitação e avisa o solicitante (CCD043)',
    request: { params: joinRequestParamsSchema },
    responses: {
      200: { description: 'Aprovada', ...data(joinRequest) },
      409: { description: 'JOIN_REQUEST_ALREADY_REVIEWED' },
    },
  }),
  route({
    method: 'post',
    path: `${PATH}/{id}/join-requests/{requestId}/reject`,
    summary: 'Recusa a solicitação e avisa o solicitante (CCD043)',
    request: { params: joinRequestParamsSchema },
    responses: {
      200: { description: 'Recusada', ...data(joinRequest) },
      409: { description: 'JOIN_REQUEST_ALREADY_REVIEWED' },
    },
  }),
  route({
    method: 'get',
    path: `${PATH}/{id}/members`,
    summary: 'Lista os membros com busca por nome ou @ (CCD043)',
    request: { params: groupParamsSchema, query: listMembersQuerySchema },
    responses: { 200: { description: 'Membros', ...page(member) } },
  }),
  route({
    method: 'patch',
    path: `${PATH}/{id}/members/{userId}`,
    summary: 'Promove a administrador ou rebaixa a membro (CCD043)',
    request: { params: memberParamsSchema, ...body(changeMemberRoleSchema) },
    responses: {
      200: { description: 'Função alterada', ...data(member) },
      422: { description: 'LAST_GROUP_ADMIN' },
    },
  }),
  route({
    method: 'delete',
    path: `${PATH}/{id}/members/{userId}`,
    summary: 'Remove o membro e o avisa (CCD043)',
    request: { params: memberParamsSchema },
    responses: {
      204: { description: 'Membro removido' },
      422: { description: 'CANNOT_REMOVE_CREATOR ou LAST_GROUP_ADMIN' },
    },
  }),
  route({
    method: 'put',
    path: `${PATH}/{id}/messages/{messageId}/pin`,
    summary: 'Fixa ou desafixa a mensagem; fixar desafixa a anterior (CCD043)',
    request: { params: messageParamsSchema, ...body(pinMessageSchema) },
    responses: { 200: { description: 'Mensagem atualizada', ...data(pinned) } },
  }),
  route({
    method: 'post',
    path: `${PATH}/{id}/leave`,
    summary: 'Sai do grupo; o último administrador não sai (CCD044)',
    request: { params: groupParamsSchema },
    responses: {
      204: { description: 'Saiu do grupo' },
      404: { description: 'MEMBER_NOT_FOUND' },
      422: { description: 'LAST_GROUP_ADMIN' },
    },
  }),
];

export function registerGroupAdministrationDocs(registry: OpenAPIRegistry): void {
  paths.forEach((path) => registry.registerPath(path));
}
