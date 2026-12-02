import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { z } from '@/lib/zod';

import { groupParamsSchema } from '@/domains/community/groups/groups.validator';
import {
  groupMessageReportSchema,
  messageReportParamsSchema,
} from './group-message-reports.validator';
import {
  groupMessageSearchQuerySchema,
  messageContextParamsSchema,
} from './group-message-search.validator';
import { groupMessagesQuerySchema } from './group-messages.validator';

const tags = ['Comunidade - Chat do grupo'];
const security = [{ bearerAuth: [] }];
const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
const errors = {
  400: { description: 'VALIDATION_ERROR' },
  401: { description: 'Autenticação necessária' },
  403: { description: 'NOT_GROUP_MEMBER' },
  404: { description: 'GROUP_NOT_FOUND' },
};

const author = z.object({
  id: z.uuid(),
  name: z.string(),
  username: z.string().nullable(),
  avatarUrl: z.string().nullable(),
});
const message = z.object({
  id: z.uuid(),
  groupId: z.uuid(),
  contentType: z.literal('TEXT'),
  content: z.string().nullable(),
  pinned: z.boolean(),
  createdAt: z.iso.datetime(),
  author,
});
const header = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  status: z.enum(['ACTIVE', 'SUSPENDED']),
  memberCount: z.number().int(),
  myRole: z.enum(['MEMBER', 'ADMIN']),
  pinnedMessage: z
    .object({
      id: z.uuid(),
      content: z.string().nullable(),
      author: z.object({ name: z.string(), username: z.string().nullable() }),
    })
    .nullable(),
});

const paths: RouteConfig[] = [
  {
    method: 'get',
    path: '/groups/{id}/chat',
    tags,
    security,
    summary:
      'Cabeçalho do chat do grupo, com a mensagem fixada; vale com o grupo suspenso (CCD044)',
    request: { params: groupParamsSchema },
    responses: {
      200: { description: 'Cabeçalho', ...json(z.object({ data: header })) },
      ...errors,
    },
  },
  {
    method: 'get',
    path: '/groups/{id}/messages',
    tags,
    security,
    summary:
      'Histórico em ordem cronológica: cursor traz as anteriores e after as posteriores (CCD044). O envio é pelo Socket.IO: group:join, group-message:send e group-message:new',
    request: { params: groupParamsSchema, query: groupMessagesQuerySchema },
    responses: {
      200: {
        description: 'Mensagens',
        ...json(
          z.object({ data: z.array(message), meta: z.object({ nextCursor: z.uuid().nullable() }) }),
        ),
      },
      ...errors,
    },
  },
  {
    method: 'post',
    path: '/groups/{id}/messages/{messageId}/reports',
    tags,
    security,
    summary: 'Denuncia a mensagem do grupo e avisa os administradores do grupo (CCD040)',
    request: { params: messageReportParamsSchema, body: json(groupMessageReportSchema) },
    responses: {
      201: {
        description: 'Denúncia registrada',
        ...json(z.object({ data: z.object({ id: z.uuid(), status: z.literal('PENDING') }) })),
      },
      ...errors,
      409: { description: 'ALREADY_REPORTED' },
      422: { description: 'CANNOT_REPORT_OWN_MESSAGE' },
    },
  },
  {
    method: 'get',
    path: '/groups/{id}/messages/search',
    tags,
    security,
    summary:
      'Busca no texto das mensagens, sem diferenciar maiúsculas nem acentos, da mais recente à mais antiga (CCD042)',
    request: { params: groupParamsSchema, query: groupMessageSearchQuerySchema },
    responses: {
      200: {
        description: 'Resultados',
        ...json(
          z.object({
            data: z.array(message),
            meta: z.object({ nextCursor: z.uuid().nullable(), total: z.number().int() }),
          }),
        ),
      },
      ...errors,
    },
  },
  {
    method: 'get',
    path: '/groups/{id}/messages/{messageId}/context',
    tags,
    security,
    summary: 'As 25 mensagens antes e as 25 depois da mensagem, para rolar até ela (CCD042)',
    request: { params: messageContextParamsSchema },
    responses: {
      200: {
        description: 'Mensagens ao redor',
        ...json(
          z.object({
            data: z.array(message),
            meta: z.object({ olderCursor: z.uuid().nullable(), newerCursor: z.uuid().nullable() }),
          }),
        ),
      },
      ...errors,
      404: { description: 'GROUP_NOT_FOUND ou GROUP_MESSAGE_NOT_FOUND' },
    },
  },
];

export function registerGroupMessagesDocs(registry: OpenAPIRegistry): void {
  paths.forEach((path) => registry.registerPath(path));
}
