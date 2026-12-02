import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { z } from '@/lib/zod';

import { favoriteTargetParamsSchema, listFavoritesQuerySchema } from './favorites.validator';

const PATH = '/me/favorites';
const tags = ['Notificações e Favoritos - Favoritos'];
const security = [{ bearerAuth: [] }];
const denied = {
  401: { description: 'Autenticação necessária' },
  403: { description: 'FORBIDDEN: só clientes e vendedores têm favoritos; o administrador não' },
};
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
const albumItem = z.object({
  id: z.uuid(),
  favoritedAt: z.iso.datetime(),
  album: z.object({
    id: z.uuid(),
    title: z.string().openapi({ example: 'Copa do Mundo 2026' }),
    publisher: z.string().nullable().openapi({ example: 'Panini' }),
    totalCards: count.openapi({ example: 680 }),
    coverUrl: z.string().nullable(),
  }),
  progress: z
    .object({
      ownedCards: count.openapi({ example: 412 }),
      totalCards: count.openapi({ example: 680 }),
      percentage: z.number().min(0).max(100).openapi({ example: 60.59 }),
    })
    .nullable()
    .openapi({ description: 'Progresso na coleção; null se o álbum não está na coleção' }),
});
const groupItem = z.object({
  id: z.uuid(),
  favoritedAt: z.iso.datetime(),
  group: z.object({
    id: z.uuid(),
    name: z.string().openapi({ example: 'Mestres Pokémon' }),
    memberCount: count.openapi({ example: 142, description: 'Membros ativos do grupo' }),
  }),
  muted: z.boolean().openapi({
    example: false,
    description: 'true quando as notificações do grupo estão silenciadas para quem chamou',
  }),
});
const summary = z.object({
  cards: count,
  albums: count,
  groups: count.openapi({ description: 'Grupos não excluídos de que quem chamou é membro ativo' }),
  total: count,
});

const target = { tags, security, request: { params: favoriteTargetParamsSchema } };

const listPath = (type: string, item: z.ZodType, summaryText: string): RouteConfig => ({
  method: 'get',
  path: `${PATH}/${type}`,
  tags,
  security,
  summary: summaryText,
  request: { query: listFavoritesQuerySchema },
  responses: {
    200: { description: 'Lista paginada', ...json(z.object({ data: z.array(item), meta })) },
    ...invalid,
    ...denied,
  },
});

const paths: RouteConfig[] = [
  {
    method: 'get',
    path: `${PATH}/summary`,
    tags,
    security,
    summary:
      'Conta os favoritos ativos por tipo, para as abas e os Itens Salvos (CCD055, CCD056, CCD057)',
    responses: {
      200: { description: 'Contagem', ...json(z.object({ data: summary })) },
      ...denied,
    },
  },
  listPath(
    'cards',
    cardItem,
    'Lista as cartas favoritadas, mais recentes primeiro, com o menor anúncio ativo (CCD056)',
  ),
  listPath(
    'albums',
    albumItem,
    'Lista os álbuns ativos favoritados, mais recentes primeiro, com o progresso na coleção (CCD055)',
  ),
  listPath(
    'groups',
    groupItem,
    'Lista os grupos favoritados de que quem chamou é membro ativo, mais recentes primeiro, com os membros ativos e o silêncio (CCD057)',
  ),
  {
    method: 'get',
    path: `${PATH}/{type}/{id}`,
    ...target,
    summary: 'Diz se o item está nos favoritos de quem chamou (CCD055, CCD056, CCD057)',
    responses: {
      200: { description: 'Estado', ...json(z.object({ data: state })) },
      ...invalid,
      ...denied,
    },
  },
  {
    method: 'put',
    path: `${PATH}/{type}/{id}`,
    ...target,
    summary: 'Favorita o item; repetir não cria outro favorito (CCD055, CCD056, CCD057, ADR-078)',
    responses: {
      200: { description: 'Favoritado', ...json(z.object({ data: state })) },
      ...invalid,
      ...denied,
      403: {
        description:
          'FORBIDDEN: só clientes e vendedores têm favoritos, o administrador não; NOT_GROUP_MEMBER: quem chamou não é membro ativo do grupo',
      },
      404: {
        description:
          'CARD_NOT_FOUND: a carta não existe, foi excluída ou está em rascunho; ALBUM_NOT_FOUND: o álbum não existe, foi excluído ou está inativo; GROUP_NOT_FOUND: o grupo não existe ou foi excluído',
      },
      422: { description: 'GROUP_UNAVAILABLE: o grupo está suspenso' },
    },
  },
  {
    method: 'delete',
    path: `${PATH}/{type}/{id}`,
    ...target,
    summary:
      'Remove o item dos favoritos (soft delete); sem favorito ativo, nada muda (CCD055, CCD056, CCD057)',
    responses: { 204: { description: 'Removido' }, ...invalid, ...denied },
  },
];

export function registerFavoritesDocs(registry: OpenAPIRegistry): void {
  paths.forEach((path) => registry.registerPath(path));
}
