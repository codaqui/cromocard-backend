import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { z } from '@/lib/zod';

import { profileReportParamsSchema, profileReportSchema } from './profile-reports.validator';

const createdReport = z.object({ id: z.uuid(), status: z.literal('PENDING') });

const path: RouteConfig = {
  method: 'post',
  path: '/profiles/{userId}/reports',
  tags: ['Perfil público'],
  summary: 'Denuncia o perfil de um usuário (CCD050)',
  description:
    'Grava reports com target_type PROFILE e status PENDING. O denunciado nunca vê quem denunciou.',
  security: [{ bearerAuth: [] }],
  request: {
    params: profileReportParamsSchema,
    body: { content: { 'application/json': { schema: profileReportSchema } } },
  },
  responses: {
    201: {
      description: 'Denúncia registrada',
      content: { 'application/json': { schema: z.object({ data: createdReport }) } },
    },
    400: {
      description: 'VALIDATION_ERROR (sem motivo, detalhe acima de 500) ou CANNOT_REPORT_SELF',
    },
    401: { description: 'Autenticação necessária' },
    403: { description: 'Só clientes e vendedores denunciam perfis' },
    404: { description: 'PROFILE_NOT_FOUND: inexistente, excluído, suspenso ou bloqueado' },
    409: {
      description: 'REPORT_ALREADY_PENDING: o usuário já tem denúncia PENDING contra o perfil',
    },
  },
};

export function registerProfileReportsDocs(registry: OpenAPIRegistry): void {
  registry.registerPath(path);
}
