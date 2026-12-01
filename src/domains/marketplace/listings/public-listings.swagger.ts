import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { z } from '@/lib/zod';

import { listPublicListingsQuerySchema } from './public-listings.validator';

const ref = z.object({ id: z.uuid(), name: z.string() });

const listing = z.object({
  id: z.uuid(),
  price: z.string().openapi({ example: '380.00' }),
  imageUrl: z
    .string()
    .nullable()
    .openapi({ description: 'Primeira foto do anúncio ou, sem foto, a frente da carta' }),
  card: z.object({ id: z.uuid(), name: z.string().openapi({ example: 'Charizard VMAX Shiny' }) }),
  category: ref.nullable().openapi({ description: 'Categoria raiz da carta ou do álbum' }),
  album: z.object({ id: z.uuid(), title: z.string() }).nullable(),
  condition: ref.nullable(),
  seller: z.object({ id: z.uuid(), username: z.string().nullable() }),
});

const meta = z.object({
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
  totalPages: z.number().int(),
});

const mostWanted = z.object({
  card: z.object({ id: z.uuid(), name: z.string(), imageUrl: z.string().nullable() }),
  category: ref.nullable(),
  salesCount: z.number().int().openapi({ example: 18 }),
  fromPrice: z
    .string()
    .nullable()
    .openapi({ example: '380.00', description: 'Menor preço ativo da carta; nulo sem anúncio' }),
});

const recentListingsPath: RouteConfig = {
  method: 'get',
  path: '/listings',
  tags: ['Marketplace - Anúncios'],
  summary: 'Anúncios ativos mais recentes, público (CCD078; fatia mínima da CCD001, L12)',
  request: { query: listPublicListingsQuerySchema },
  responses: {
    200: {
      description: 'Anúncios ativos, com estoque e de vendedor ativo, do mais novo ao mais antigo',
      content: { 'application/json': { schema: z.object({ data: z.array(listing), meta }) } },
    },
    400: { description: 'VALIDATION_ERROR: page, pageSize ou sort inválido' },
  },
};

const mostWantedPath: RouteConfig = {
  method: 'get',
  path: '/listings/most-wanted',
  tags: ['Marketplace - Anúncios'],
  summary: 'As 4 cartas mais vendidas nos últimos 30 dias, público (CCD001)',
  responses: {
    200: {
      description: 'Pedidos COMPLETED por released_at, somando quantity; lista vazia sem vendas',
      content: { 'application/json': { schema: z.object({ data: z.array(mostWanted) }) } },
    },
  },
};

export function registerPublicListingsDocs(registry: OpenAPIRegistry): void {
  registry.registerPath(recentListingsPath);
  registry.registerPath(mostWantedPath);
}
