import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { z } from '@/lib/zod';

import { searchSellersQuerySchema } from './public-sellers.validator';

const count = z.number().int();

const sellersPageResponse = z.object({
  data: z.array(
    z.object({
      id: z.uuid(),
      username: z.string().nullable(),
      avatarUrl: z.string().nullable(),
      location: z.object({ city: z.string(), state: z.string() }).nullable(),
      activeListingsCount: count,
    }),
  ),
  meta: z.object({ page: count, pageSize: count, total: count, totalPages: count }),
});

const publicSellersPaths: RouteConfig[] = [
  {
    method: 'get',
    path: '/sellers',
    tags: ['Marketplace - Anúncios públicos'],
    summary:
      'Busca pública de vendedores ativos com anúncio ativo, pelo nome de usuário, com a cidade e o total de anúncios (CCD067)',
    request: { query: searchSellersQuerySchema },
    responses: {
      200: {
        description: 'Vendedores encontrados',
        content: { 'application/json': { schema: sellersPageResponse } },
      },
      400: { description: 'VALIDATION_ERROR: termo ausente ou fora de 2 a 100 caracteres' },
    },
  },
];

export function registerPublicSellersDocs(registry: OpenAPIRegistry): void {
  publicSellersPaths.forEach((path) => registry.registerPath(path));
}
