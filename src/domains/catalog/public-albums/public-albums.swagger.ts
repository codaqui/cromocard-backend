import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { z } from '@/lib/zod';

import {
  albumIdParamSchema,
  listAlbumCardsQuerySchema,
  listAlbumOptionsQuerySchema,
} from './public-albums.validator';

const tags = ['Catálogo - Álbum público'];
const count = z.number().int().min(0);
const positive = z.number().int().min(1);
const meta = z.object({ page: positive, pageSize: positive, total: count, totalPages: count });
const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
const notFound = { description: 'ALBUM_NOT_FOUND: inexistente, excluído ou inativo' };

const option = z.object({ id: z.uuid(), title: z.string() });

const detail = z.object({
  id: z.uuid(),
  title: z.string().openapi({ example: 'Destinos Brilhantes' }),
  description: z.string().nullable(),
  coverUrl: z.string().nullable(),
  year: z.number().int().nullable(),
  totalCards: count,
  category: z.object({ id: z.uuid(), name: z.string() }).nullable(),
});

const card = z.object({
  id: z.uuid(),
  number: z.string().nullable(),
  name: z.string(),
  frontImageUrl: z.string().nullable(),
});

const paths: RouteConfig[] = [
  {
    method: 'get',
    path: '/albums',
    tags,
    summary: 'Álbuns ativos do catálogo, por título, para o filtro Coleção (CCD024)',
    request: { query: listAlbumOptionsQuerySchema },
    responses: {
      200: { description: 'Lista paginada', ...json(z.object({ data: z.array(option), meta })) },
    },
  },
  {
    method: 'get',
    path: '/albums/{id}',
    tags,
    summary: 'Página pública do álbum: capa, descrição e dados (CCD002, EA-002-01)',
    request: { params: albumIdParamSchema },
    responses: {
      200: { description: 'Álbum', ...json(z.object({ data: detail })) },
      400: { description: 'VALIDATION_ERROR: id não é uuid' },
      404: notFound,
    },
  },
  {
    method: 'get',
    path: '/albums/{id}/cards',
    tags,
    summary: 'Cartas publicadas do álbum por número, com busca por nome ou número (CCD002)',
    request: { params: albumIdParamSchema, query: listAlbumCardsQuerySchema },
    responses: {
      200: { description: 'Lista paginada', ...json(z.object({ data: z.array(card), meta })) },
      400: { description: 'VALIDATION_ERROR: id, termo ou paginação inválidos' },
      404: notFound,
    },
  },
];

export function registerPublicAlbumsDocs(registry: OpenAPIRegistry): void {
  paths.forEach((path) => registry.registerPath(path));
}
