import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { z } from '@/lib/zod';

import { createAddressSchema } from './addresses.validator';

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
    summary: 'Cadastra um endereço; o primeiro vira o principal (CCD072, R26)',
    security: [{ bearerAuth: [] }],
    request: { body: json(createAddressSchema) },
    responses: {
      201: {
        description: 'Endereço cadastrado',
        ...json(z.object({ data: addressResponseSchema })),
      },
      400: { description: 'VALIDATION_ERROR: campo obrigatório vazio, CEP ou UF inválidos' },
      401: { description: 'UNAUTHORIZED' },
    },
  },
];

export function registerAddressesDocs(registry: OpenAPIRegistry): void {
  paths.forEach((path) => registry.registerPath(path));
}
