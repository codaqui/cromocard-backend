import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { z } from '@/lib/zod';

import {
  favoriteTargetParamsSchema,
  favoriteTypeParamsSchema,
  listFavoritesQuerySchema,
} from './favorites.validator';

const PATH = '/me/favorites';
const tags = ['Notificações e Favoritos - Favoritos'];
const security = [{ bearerAuth: [] }];
const unauthorized = { 401: { description: 'Autenticação necessária' } };
const invalid = { 400: { description: 'VALIDATION_ERROR: tipo ou identificador inválido' } };

const count = z.number().int().min(0);
const positive = z.number().int().min(1);
const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });

const state = z.object({ favorited: z.boolean() });
const meta = z.object({ page: positive, pageSize: positive, total: count, totalPages: count });
const cardItem = z.object({
  id: z.uuid(),
  favoritedAt: z.iso.datetime(),
  card: z.object({
    id: z.uuid(),
    name: z.string().openapi({ example: 'Lionel Messi' }),
    number: z.string().nullable().openapi({ example: '10' }),
    frontImageUrl: z.string().nullable(),
    album: z.object({ id: z.uuid(), title: z.string() }).nullable(),
  }),
  lowestListingPrice: z.string().nullable().openapi({ example: '1750.00' }),
});
const summary = z.object({ cards: count, albums: count, groups: count, total: count });

const target = { tags, security, request: { params: favoriteTargetParamsSchema } };

const paths: RouteConfig[] = [
  {
    method: 'get',
    path: `${PATH}/summary`,
    tags,
    security,
    summary: 'Conta os favoritos ativos por tipo, para as abas e os Itens Salvos (CCD056)',
    responses: {
      200: { description: 'Contagem', ...json(z.object({ data: summary })) },
      ...unauthorized,
    },
  },
  {
    method: 'get',
    path: `${PATH}/{type}`,
    tags,
    security,
    summary:
      'Lista as cartas favoritadas, mais recentes primeiro, com o menor anúncio ativo (CCD056)',
    request: { params: favoriteTypeParamsSchema, query: listFavoritesQuerySchema },
    responses: {
      200: { description: 'Lista paginada', ...json(z.object({ data: z.array(cardItem), meta })) },
      ...invalid,
      ...unauthorized,
    },
  },
  {
    method: 'get',
    path: `${PATH}/{type}/{id}`,
    ...target,
    summary: 'Diz se o item está nos favoritos de quem chamou (CCD056)',
    responses: {
      200: { description: 'Estado', ...json(z.object({ data: state })) },
      ...invalid,
      ...unauthorized,
    },
  },
  {
    method: 'put',
    path: `${PATH}/{type}/{id}`,
    ...target,
    summary: 'Favorita o item; repetir não cria outro favorito (CCD056, ADR-078)',
    responses: {
      200: { description: 'Favoritado', ...json(z.object({ data: state })) },
      ...invalid,
      ...unauthorized,
      404: { description: 'CARD_NOT_FOUND: a carta não existe, foi excluída ou está em rascunho' },
    },
  },
  {
    method: 'delete',
    path: `${PATH}/{type}/{id}`,
    ...target,
    summary: 'Remove o item dos favoritos (soft delete); sem favorito ativo, nada muda (CCD056)',
    responses: { 204: { description: 'Removido' }, ...invalid, ...unauthorized },
  },
];

export function registerFavoritesDocs(registry: OpenAPIRegistry): void {
  paths.forEach((path) => registry.registerPath(path));
}
