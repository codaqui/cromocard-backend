import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { z } from '@/lib/zod';

import { createAddressBodySchema, updateAddressSchema } from './addresses.validator';

const tags = ['Perfil - Endereços'];

export const addressResponseSchema = z.object({
  id: z.uuid(),
  label: z.string().openapi({ example: 'Apartamento Bela Vista' }),
  zipCode: z.string().openapi({ example: '01310-200' }),
  street: z.string(),
  number: z.string(),
  complement: z.string().nullable(),
  neighborhood: z.string(),
  city: z.string(),
  state: z.string().length(2),
  isPrimary: z.boolean(),
});

const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });

const paths: RouteConfig[] = [
  {
    method: 'get',
    path: '/me/addresses',
    tags,
    summary: 'Endereços do usuário, o principal primeiro (CCD072, R26)',
    security: [{ bearerAuth: [] }],
    responses: {
      200: {
        description: 'Endereços',
        ...json(z.object({ data: z.array(addressResponseSchema) })),
      },
      401: { description: 'UNAUTHORIZED' },
    },
  },
  {
    method: 'post',
    path: '/me/addresses',
    tags,
    summary:
      'Cadastra um endereço; o primeiro ou o marcado vira o principal (CCD072, R26; CCD048, R12, R21)',
    security: [{ bearerAuth: [] }],
    request: { body: json(createAddressBodySchema) },
    responses: {
      201: {
        description: 'Endereço cadastrado',
        ...json(z.object({ data: addressResponseSchema })),
      },
      400: { description: 'VALIDATION_ERROR: campo obrigatório vazio, CEP ou UF inválidos' },
      401: { description: 'UNAUTHORIZED' },
    },
  },
  {
    method: 'patch',
    path: '/me/addresses/{id}',
    tags,
    summary:
      'Edita um endereço; o já usado em pedido vira um endereço novo, e o original fica no pedido (CCD048, R13, R22)',
    security: [{ bearerAuth: [] }],
    request: { params: z.object({ id: z.uuid() }), body: json(updateAddressSchema) },
    responses: {
      200: {
        description: 'Endereço que ficou na lista',
        ...json(z.object({ data: addressResponseSchema })),
      },
      400: { description: 'VALIDATION_ERROR' },
      401: { description: 'UNAUTHORIZED' },
      403: { description: 'FORBIDDEN (administrador)' },
      404: { description: 'ADDRESS_NOT_FOUND' },
    },
  },
  {
    method: 'post',
    path: '/me/addresses/{id}/make-primary',
    tags,
    summary: 'Torna o endereço o principal e tira a marcação do anterior (CCD048, R14)',
    security: [{ bearerAuth: [] }],
    request: { params: z.object({ id: z.uuid() }) },
    responses: {
      200: {
        description: 'Lista atualizada',
        ...json(z.object({ data: z.array(addressResponseSchema) })),
      },
      401: { description: 'UNAUTHORIZED' },
      403: { description: 'FORBIDDEN (administrador)' },
      404: { description: 'ADDRESS_NOT_FOUND' },
    },
  },
  {
    method: 'delete',
    path: '/me/addresses/{id}',
    tags,
    summary: 'Remove um endereço secundário (soft delete) (CCD048, R15, R16)',
    security: [{ bearerAuth: [] }],
    request: { params: z.object({ id: z.uuid() }) },
    responses: {
      204: { description: 'Endereço removido' },
      401: { description: 'UNAUTHORIZED' },
      403: { description: 'FORBIDDEN (administrador)' },
      404: { description: 'ADDRESS_NOT_FOUND' },
      422: { description: 'PRIMARY_ADDRESS_REQUIRED' },
    },
  },
];

export function registerAddressesDocs(registry: OpenAPIRegistry): void {
  paths.forEach((path) => registry.registerPath(path));
}
