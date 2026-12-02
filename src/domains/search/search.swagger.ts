import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { searchCatalogQuerySchema } from '@/domains/catalog/cards/cards.validator';
import { z } from '@/lib/zod';

import { searchPageQuerySchema, searchQuerySchema } from './search.validator';

const tags = ['Busca global'];
const count = z.number().int().min(0);
const positive = z.number().int().min(1);
const named = z.object({ id: z.uuid(), name: z.string() });
const meta = z.object({ page: positive, pageSize: positive, total: count, totalPages: count });
const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
const badTerm = { description: 'VALIDATION_ERROR: q ausente ou fora de 2 a 100 caracteres' };

const user = z.object({
  id: z.uuid(),
  username: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  salesCount: count.nullable().openapi({ description: 'Pedidos COMPLETED; nulo para o cliente' }),
});
const group = z.object({
  id: z.uuid(),
  name: z.string(),
  membersCount: count,
  accessType: z.enum(['OPEN', 'CLOSED']),
});
const album = z.object({
  id: z.uuid(),
  title: z.string(),
  category: named.nullable(),
  totalCards: count,
});
const listing = z.object({ id: z.uuid(), price: z.string(), card: named }).passthrough();
const catalogCard = z.object({
  id: z.uuid(),
  name: z.string(),
  number: z.string().nullable(),
  frontImageUrl: z.string().nullable(),
  album: z.object({ id: z.uuid(), title: z.string() }).nullable(),
  rarity: named.nullable(),
});
const summary = z.object({
  listings: z.array(listing),
  users: z.array(user),
  groups: z.array(group),
  albums: z.array(album),
  counts: z.object({ cards: count, users: count, groups: count, albums: count }),
});

const tabPath = (path: string, item: z.ZodType, summaryText: string): RouteConfig => ({
  method: 'get',
  path: `/search/${path}`,
  tags,
  summary: summaryText,
  request: { query: searchPageQuerySchema },
  responses: {
    200: { description: 'Lista paginada', ...json(z.object({ data: z.array(item), meta })) },
    400: badTerm,
  },
});

const paths: RouteConfig[] = [
  {
    method: 'get',
    path: '/search',
    tags,
    summary:
      'Contagens das abas e a aba Tudo: 4 anúncios, 2 usuários, 2 grupos e 2 álbuns (CCD002)',
    request: { query: searchQuerySchema },
    responses: {
      200: { description: 'Resumo da busca', ...json(z.object({ data: summary })) },
      400: badTerm,
    },
  },
  {
    method: 'get',
    path: '/search/cards',
    tags,
    summary: 'Aba Cartas: cartas do catálogo por nome ou número e filtros combinados (CCD024)',
    request: { query: searchCatalogQuerySchema },
    responses: {
      200: {
        description: 'Lista paginada',
        ...json(z.object({ data: z.array(catalogCard), meta })),
      },
      400: { description: 'VALIDATION_ERROR: termo, filtro ou paginação inválidos' },
    },
  },
  tabPath('users', user, 'Aba Usuários: clientes e vendedores ativos (CCD002)'),
  tabPath('groups', group, 'Aba Grupos: grupos ativos ou advertidos (CCD002)'),
  tabPath('albums', album, 'Aba Álbuns: álbuns ativos do catálogo (CCD002)'),
];

export function registerSearchDocs(registry: OpenAPIRegistry): void {
  paths.forEach((path) => registry.registerPath(path));
}
