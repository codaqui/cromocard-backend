import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import {
  ALLOWED_IMAGE_TYPES_LABEL,
  MAX_UPLOAD_SIZE_IN_MEGABYTES,
} from '@/domains/uploads/uploads.module';
import { z } from '@/lib/zod';

import { updateMeSchema } from './profile.validator';

const tags = ['Perfil'];
const security = [{ bearerAuth: [] }];

const myProfileSchema = z.object({
  id: z.uuid(),
  name: z.string().openapi({ example: 'Ana Colecionadora' }),
  email: z.email(),
  role: z.enum(['CUSTOMER', 'SELLER', 'ADMIN']),
  emailVerified: z.boolean(),
  createdAt: z.iso.datetime(),
  username: z.string().nullable().openapi({ example: 'ana.tcg' }),
  phone: z.string().nullable(),
  profile: z.object({
    bio: z.string().nullable(),
    avatarUrl: z.string().nullable(),
  }),
});

const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
const profileResponse = { description: 'Perfil', ...json(z.object({ data: myProfileSchema })) };

const avatarForm = z.object({
  file: z.string().openapi({
    type: 'string',
    format: 'binary',
    description: `${ALLOWED_IMAGE_TYPES_LABEL} até ${MAX_UPLOAD_SIZE_IN_MEGABYTES} MB`,
  }),
});

const paths: RouteConfig[] = [
  {
    method: 'get',
    path: '/users/me',
    tags,
    security,
    summary: 'Dados e perfil do usuário logado, com a bio e a foto (CCD048)',
    responses: { 200: profileResponse, 401: { description: 'UNAUTHORIZED' } },
  },
  {
    method: 'patch',
    path: '/users/me',
    tags,
    security,
    summary: 'Atualiza nome, @, celular e bio do cliente ou vendedor (CCD048, R4–R7)',
    request: { body: json(updateMeSchema) },
    responses: {
      200: profileResponse,
      400: { description: 'VALIDATION_ERROR' },
      401: { description: 'UNAUTHORIZED' },
      403: { description: 'FORBIDDEN (administrador)' },
      409: { description: 'USERNAME_TAKEN' },
    },
  },
  {
    method: 'post',
    path: '/users/me/avatar',
    tags,
    security,
    summary: 'Envia a foto do perfil (CCD048, R9, R10)',
    request: { body: { content: { 'multipart/form-data': { schema: avatarForm } } } },
    responses: {
      200: profileResponse,
      400: { description: 'VALIDATION_ERROR (sem arquivo ou tipo não aceito)' },
      401: { description: 'UNAUTHORIZED' },
      403: { description: 'FORBIDDEN (administrador)' },
      413: { description: 'FILE_TOO_LARGE' },
    },
  },
  {
    method: 'delete',
    path: '/users/me/avatar',
    tags,
    security,
    summary: 'Remove a foto do perfil (CCD048, R19)',
    responses: {
      200: profileResponse,
      401: { description: 'UNAUTHORIZED' },
      403: { description: 'FORBIDDEN (administrador)' },
    },
  },
];

export function registerProfileDocs(registry: OpenAPIRegistry): void {
  paths.forEach((path) => registry.registerPath(path));
}
