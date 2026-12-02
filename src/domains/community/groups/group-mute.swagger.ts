import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { z } from '@/lib/zod';

import { muteGroupBodySchema } from './group-mute.validator';
import { groupParamsSchema } from './groups.validator';

const PATH = '/groups/{id}/mute';
const tags = ['Comunidade - Grupos'];
const security = [{ bearerAuth: [] }];
const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });

const state = z.object({
  mutedUntil: z.iso.datetime().nullable().openapi({ example: '2026-12-01T23:12:00.000Z' }),
  untilReactivated: z.boolean(),
});

const params = { params: groupParamsSchema };

const errors = {
  400: { description: 'VALIDATION_ERROR: identificador ou período inválido' },
  401: { description: 'Autenticação necessária' },
  403: {
    description: 'NOT_GROUP_MEMBER: quem chamou não é membro do grupo; FORBIDDEN: administrador',
  },
  404: { description: 'GROUP_NOT_FOUND: o grupo não existe, foi excluído ou está suspenso' },
};

const paths: RouteConfig[] = [
  {
    method: 'get',
    path: PATH,
    tags,
    security,
    request: params,
    summary: 'Diz se o grupo está silenciado para quem chamou (CCD041)',
    responses: { 200: { description: 'Estado', ...json(z.object({ data: state })) }, ...errors },
  },
  {
    method: 'put',
    path: PATH,
    tags,
    security,
    request: { ...params, body: json(muteGroupBodySchema) },
    summary: 'Silencia os avisos do grupo pelo período escolhido (CCD041, ADR-096)',
    responses: {
      200: { description: 'Silenciado', ...json(z.object({ data: state })) },
      ...errors,
    },
  },
  {
    method: 'delete',
    path: PATH,
    tags,
    security,
    request: params,
    summary: 'Reativa os avisos do grupo na hora (CCD041)',
    responses: { 204: { description: 'Reativado' }, ...errors },
  },
];

export function registerGroupMuteDocs(registry: OpenAPIRegistry): void {
  paths.forEach((path) => registry.registerPath(path));
}
