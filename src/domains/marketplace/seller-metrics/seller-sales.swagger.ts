import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { z } from '@/lib/zod';

import { salesSummaryQuerySchema } from './seller-metrics.validator';

const money = z.string().openapi({ example: '600.00' });
const count = z.number().int();
const dayPoint = z.object({ date: z.string(), revenue: money, units: count });

const salesSummaryResponse = z.object({
  data: z.object({
    range: z.object({ from: z.iso.datetime(), to: z.iso.datetime() }),
    sales: z.object({
      revenue: money,
      count,
      units: count,
      variationPercent: z.number().nullable(),
    }),
    payouts: z.object({ released: money, pending: money }),
    daily: z.array(dayPoint),
    highlights: z.object({
      bestDay: dayPoint.nullable(),
      today: z.object({ revenue: money, units: count }),
    }),
    hasSalesEver: z.boolean(),
  }),
});

const sellerSalesPaths: RouteConfig[] = [
  {
    method: 'get',
    path: '/me/sales-summary',
    tags: ['Marketplace - Métricas do vendedor'],
    security: [{ bearerAuth: [] }],
    summary:
      'Resumo de vendas do vendedor no período: total, variação, liberado, série por dia e destaques (CCD092)',
    request: { query: salesSummaryQuerySchema },
    responses: {
      200: {
        description: 'Resumo de vendas',
        content: { 'application/json': { schema: salesSummaryResponse } },
      },
      400: { description: 'VALIDATION_ERROR: período ou intervalo inválidos' },
      401: { description: 'Autenticação necessária' },
      403: { description: 'Apenas vendedores' },
    },
  },
];

export function registerSellerSalesDocs(registry: OpenAPIRegistry): void {
  sellerSalesPaths.forEach((path) => registry.registerPath(path));
}
