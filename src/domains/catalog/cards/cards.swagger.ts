import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { listCardListingsQuerySchema } from '@/domains/marketplace/listings/listings.contract';
import { z } from '@/lib/zod';

import { cardIdParamSchema, searchCardsQuerySchema } from './cards.validator';

const tags = ['Catálogo - Perfil público da carta'];
const money = z.string().openapi({ example: '1750.00' });
const named = z.object({ id: z.uuid(), name: z.string() }).nullable();
const count = z.number().int().min(0);
const positive = z.number().int().min(1);

const profile = z.object({
  id: z.uuid(),
  name: z.string().openapi({ example: 'Lionel Messi' }),
  images: z.object({
    front: z.string().nullable(),
    back: z.string().nullable(),
    photos: z.array(z.string()),
  }),
  breadcrumb: z.object({ category: named }),
  identification: z.object({
    number: z.string().nullable(),
    album: z.object({ id: z.uuid(), title: z.string() }).nullable(),
    category: named,
    rarity: named,
    language: named,
  }),
  market: z.object({
    averagePrice: money.nullable().openapi({ description: 'Média das vendas dos últimos 30 dias' }),
    lowestListingPrice: money.nullable(),
    activeListingsCount: count,
  }),
});

const listing = z.object({
  id: z.uuid(),
  price: money,
  condition: z.object({ name: z.string() }).nullable(),
  seller: z.object({
    id: z.uuid(),
    username: z.string().nullable(),
    location: z.object({ city: z.string(), state: z.string() }).nullable(),
  }),
});

const searchResult = z.object({
  id: z.uuid(),
  name: z.string().openapi({ example: 'Kylian Mbappé' }),
  number: z.string().nullable().openapi({ example: '09' }),
  variant: z.string().nullable().openapi({ example: 'Refractor' }),
  frontImageUrl: z.string().nullable(),
  album: z.object({ id: z.uuid(), title: z.string() }).nullable(),
  inCollection: z
    .object({ status: z.enum(['OWNED', 'DUPLICATE']), quantity: positive })
    .nullable()
    .openapi({ description: 'A carta na coleção de quem busca; null quando não está (CCD022)' }),
});

const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
const meta = z.object({ page: positive, pageSize: positive, total: count, totalPages: count });
const notFound = { description: 'CARD_NOT_FOUND: inexistente, excluída ou rascunho' };

const paths: RouteConfig[] = [
  {
    method: 'get',
    path: '/cards/search',
    tags,
    summary:
      'Busca do modal Adicionar carta: nome ou número, até 20, o álbum aberto primeiro (CCD021)',
    security: [{ bearerAuth: [] }],
    request: { query: searchCardsQuerySchema },
    responses: {
      200: { description: 'Cartas publicadas', ...json(z.object({ data: z.array(searchResult) })) },
      400: { description: 'VALIDATION_ERROR: q com menos de 2 ou mais de 60 caracteres' },
      401: { description: 'UNAUTHORIZED: sem token' },
      403: { description: 'FORBIDDEN: papel ADMIN' },
    },
  },
  {
    method: 'get',
    path: '/cards/{id}',
    tags,
    summary: 'Perfil público da carta: imagens, identificação e mercado (CCD030)',
    request: { params: cardIdParamSchema },
    responses: {
      200: { description: 'Perfil da carta', ...json(z.object({ data: profile })) },
      400: { description: 'VALIDATION_ERROR: id não é uuid' },
      404: notFound,
    },
  },
  {
    method: 'get',
    path: '/cards/{id}/listings',
    tags,
    summary: 'Anúncios ativos com estoque da carta, do menor preço ao maior (CCD030, CCD079)',
    request: { params: cardIdParamSchema, query: listCardListingsQuerySchema },
    responses: {
      200: { description: 'Lista paginada', ...json(z.object({ data: z.array(listing), meta })) },
      400: { description: 'VALIDATION_ERROR: id ou paginação inválidos' },
      404: notFound,
    },
  },
];

export function registerCardsDocs(registry: OpenAPIRegistry): void {
  paths.forEach((path) => registry.registerPath(path));
}
