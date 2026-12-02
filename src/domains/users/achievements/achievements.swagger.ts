import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { z } from '@/lib/zod';

import {
  achievementParamsSchema,
  profileAchievementParamsSchema,
  profileParamsSchema,
} from './achievements.validator';

const tags = ['Perfil - Conquistas'];

const achievementSchema = z.object({
  id: z.uuid(),
  name: z.string().openapi({ example: 'Álbum completo' }),
  description: z.string().openapi({ example: 'Completou um álbum' }),
  iconUrl: z.string().nullable().openapi({ example: '🏆' }),
  obtainedAt: z.iso.datetime().nullable(),
});

const achievementDetailSchema = achievementSchema.extend({
  criteria: z
    .string()
    .openapi({ example: 'Ter ao menos 1 álbum da coleção com 100% de progresso' }),
});

const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });

const listResponse = (description: string) => ({
  description,
  ...json(z.object({ data: z.array(achievementSchema) })),
});

const detailResponse = {
  description: 'Conquista',
  ...json(z.object({ data: achievementDetailSchema })),
};

const notFound = 'ACHIEVEMENT_NOT_FOUND: conquista excluída';
const publicNotFound = `PROFILE_NOT_FOUND: perfil inexistente, excluído, suspenso ou bloqueado · ${notFound} ou não obtida`;

const myPaths: RouteConfig[] = [
  {
    method: 'get',
    path: '/users/me/achievements',
    tags,
    summary: 'Vitrine do próprio perfil: as conquistas ativas, obtidas com a data (CCD049, R11)',
    security: [{ bearerAuth: [] }],
    responses: { 200: listResponse('Conquistas'), 401: { description: 'UNAUTHORIZED' } },
  },
  {
    method: 'get',
    path: '/users/me/achievements/{achievementId}',
    tags,
    summary: 'Detalhe de uma conquista no próprio perfil (CCD049, R6)',
    security: [{ bearerAuth: [] }],
    request: { params: achievementParamsSchema },
    responses: {
      200: detailResponse,
      400: { description: 'VALIDATION_ERROR' },
      401: { description: 'UNAUTHORIZED' },
      404: { description: notFound },
    },
  },
];

const publicPaths: RouteConfig[] = [
  {
    method: 'get',
    path: '/profiles/{userId}/achievements',
    tags,
    summary: 'Vitrine do perfil público: só as conquistas obtidas (CCD049, R5)',
    request: { params: profileParamsSchema },
    responses: {
      200: listResponse('Conquistas obtidas'),
      400: { description: 'VALIDATION_ERROR' },
      404: { description: 'PROFILE_NOT_FOUND' },
    },
  },
  {
    method: 'get',
    path: '/profiles/{userId}/achievements/{achievementId}',
    tags,
    summary: 'Detalhe de uma conquista obtida no perfil público (CCD049, R6)',
    request: { params: profileAchievementParamsSchema },
    responses: {
      200: detailResponse,
      400: { description: 'VALIDATION_ERROR' },
      404: { description: publicNotFound },
    },
  },
];

export function registerMyAchievementsDocs(registry: OpenAPIRegistry): void {
  myPaths.forEach((path) => registry.registerPath(path));
}

export function registerPublicAchievementsDocs(registry: OpenAPIRegistry): void {
  publicPaths.forEach((path) => registry.registerPath(path));
}
