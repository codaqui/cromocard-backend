import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { z } from '@/lib/zod';

import { publicProfileParamsSchema } from './public-profile.validator';

const publicProfile = z.object({
  id: z.uuid(),
  username: z.string().nullable().openapi({ example: 'tiago_trocas' }),
  location: z
    .object({ city: z.string(), state: z.string().length(2) })
    .nullable()
    .openapi({ description: 'Cidade e UF do endereço principal; nulo sem endereço' }),
  memberSince: z.iso.datetime().openapi({ description: 'Criação da conta' }),
  isSeller: z.boolean().openapi({ description: 'Papel SELLER (selo "Vendedor")' }),
  payoutVerified: z
    .boolean()
    .openapi({ description: 'Conta Stripe READY (selo "Conta de recebimento verificada")' }),
  completedSales: z.number().int().openapi({ example: 312, description: 'Pedidos COMPLETED' }),
  activeListings: z
    .number()
    .int()
    .openapi({ example: 1, description: 'Anúncios visíveis no marketplace' }),
});

const path: RouteConfig = {
  method: 'get',
  path: '/profiles/{userId}',
  tags: ['Perfil público'],
  summary: 'Perfil público do usuário, sem login (CCD080)',
  description: 'Nunca traz nome completo, e-mail, CPF nem endereço (R9).',
  request: { params: publicProfileParamsSchema },
  responses: {
    200: {
      description: 'Perfil público',
      content: { 'application/json': { schema: z.object({ data: publicProfile }) } },
    },
    400: { description: 'VALIDATION_ERROR: userId não é uuid' },
    404: { description: 'PROFILE_NOT_FOUND: inexistente, excluído, suspenso ou bloqueado' },
  },
};

export function registerPublicProfileDocs(registry: OpenAPIRegistry): void {
  registry.registerPath(path);
}
