import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { z } from '@/lib/zod';

import { updateSellerProfileSchema } from './seller-profile.validator';

const tags = ['Perfil - Loja do vendedor'];

const sellerProfileResponse = z.object({
  data: z.object({
    storeName: z.string().openapi({ example: 'Elisa Cartas Raras' }),
    storeNameEditable: z.boolean(),
    username: z.string().nullable().openapi({ example: 'elisa.raras' }),
    bio: z.string().nullable(),
    avatarUrl: z.string().nullable(),
  }),
});

const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });

const commonErrors = {
  401: { description: 'UNAUTHORIZED' },
  403: { description: 'FORBIDDEN: apenas vendedores' },
};

const paths: RouteConfig[] = [
  {
    method: 'get',
    path: '/me/seller-profile',
    tags,
    summary: 'Perfil da loja do vendedor: nome, bio, logo e endereço (CCD091)',
    security: [{ bearerAuth: [] }],
    responses: {
      200: { description: 'Perfil da loja', ...json(sellerProfileResponse) },
      ...commonErrors,
    },
  },
  {
    method: 'patch',
    path: '/me/seller-profile',
    tags,
    summary: 'Atualiza o nome da loja, a bio e o logo (CCD091)',
    security: [{ bearerAuth: [] }],
    request: { body: json(updateSellerProfileSchema) },
    responses: {
      200: { description: 'Perfil da loja atualizado', ...json(sellerProfileResponse) },
      400: { description: 'VALIDATION_ERROR: nome, bio ou logo inválidos' },
      ...commonErrors,
      422: { description: 'STORE_NAME_NOT_EDITABLE: vendedor sem credenciamento' },
    },
  },
];

export function registerSellerProfileDocs(registry: OpenAPIRegistry): void {
  paths.forEach((path) => registry.registerPath(path));
}
