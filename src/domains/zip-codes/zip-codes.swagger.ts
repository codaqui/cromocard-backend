import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';

import { z } from '@/lib/zod';

import { zipCodeParamSchema } from './zip-codes.validator';

const zipCodeAddressSchema = z.object({
  zipCode: z.string().openapi({ example: '01310-100' }),
  street: z.string().openapi({ example: 'Avenida Paulista' }),
  neighborhood: z.string().openapi({ example: 'Bela Vista' }),
  city: z.string().openapi({ example: 'São Paulo' }),
  state: z.string().length(2).openapi({ example: 'SP' }),
});

export function registerZipCodesDocs(registry: OpenAPIRegistry): void {
  registry.registerPath({
    method: 'get',
    path: '/zip-codes/{zipCode}',
    tags: ['Perfil - Endereços'],
    summary:
      'Busca o endereço pelo CEP, no ViaCEP com o BrasilAPI de reserva (CCD048, R20; ADR-009)',
    security: [{ bearerAuth: [] }],
    request: { params: zipCodeParamSchema },
    responses: {
      200: {
        description: 'Endereço do CEP',
        content: { 'application/json': { schema: z.object({ data: zipCodeAddressSchema }) } },
      },
      400: { description: 'VALIDATION_ERROR: CEP fora do formato 00000-000' },
      401: { description: 'UNAUTHORIZED' },
      403: { description: 'FORBIDDEN (administrador)' },
      404: { description: 'ZIP_CODE_NOT_FOUND' },
      503: { description: 'ZIP_CODE_UNAVAILABLE: preencha o endereço à mão' },
    },
  });
}
