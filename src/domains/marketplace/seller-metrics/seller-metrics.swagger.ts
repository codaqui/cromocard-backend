import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { z } from '@/lib/zod';

import { TOP_CARDS_SORTS, topCardsQuerySchema } from './seller-metrics.validator';

const money = z.string().openapi({ example: '6400.00' });

const topCardsResponse = z.object({
  data: z.array(
    z.object({
      position: z.number().int(),
      unitsSold: z.number().int(),
      averagePrice: money,
      revenue: money,
      card: z.object({
        id: z.uuid(),
        name: z.string(),
        number: z.string().nullable(),
        frontImageUrl: z.string().nullable(),
        album: z.object({ title: z.string() }).nullable(),
      }),
      condition: z.object({ name: z.string() }).nullable(),
    }),
  ),
  meta: z.object({
    limit: z.number().int(),
    sort: z.enum(TOP_CARDS_SORTS),
    hasSalesEver: z.boolean(),
  }),
});

const sellerMetricsPaths: RouteConfig[] = [
  {
    method: 'get',
    path: '/me/top-cards',
    tags: ['Marketplace - Métricas do vendedor'],
    security: [{ bearerAuth: [] }],
    summary:
      'As 5 cartas mais vendidas do vendedor no período, por faturamento ou por unidades (CCD093)',
    request: { query: topCardsQuerySchema },
    responses: {
      200: {
        description: 'Ranking e se o vendedor já vendeu alguma vez',
        content: { 'application/json': { schema: topCardsResponse } },
      },
      400: { description: 'VALIDATION_ERROR: período, intervalo ou ordenação inválidos' },
      401: { description: 'Autenticação necessária' },
      403: { description: 'Apenas vendedores' },
    },
  },
];

export function registerSellerMetricsDocs(registry: OpenAPIRegistry): void {
  sellerMetricsPaths.forEach((path) => registry.registerPath(path));
}
