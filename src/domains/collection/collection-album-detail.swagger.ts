import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { CollectionCardStatus } from '@/generated/prisma/enums';
import { z } from '@/lib/zod';

import { albumIdParamSchema, listAlbumCardsQuerySchema } from './collection-album-detail.validator';

const tags = ['Coleção'];
const security = [{ bearerAuth: [] }];
const count = z.number().int().min(0);
const positive = z.number().int().min(1);
const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });

const errors = {
  400: { description: 'VALIDATION_ERROR: álbum, aba ou paginação inválida' },
  401: { description: 'Autenticação necessária' },
  403: { description: 'Só clientes e vendedores têm coleção; o administrador vai ao BackOffice' },
  404: {
    description: 'COLLECTION_ALBUM_NOT_FOUND: o álbum não está na coleção do cliente (L2)',
  },
};

const albumOption = z.object({ albumId: z.uuid(), title: z.string() });

const detail = z.object({
  albumId: z.uuid(),
  title: z.string().openapi({ example: 'Copa do Mundo 2026' }),
  publisher: z.string().nullable().openapi({ example: 'Panini' }),
  coverUrl: z.string().nullable(),
  totalCards: count.openapi({ description: 'Total de cartas do álbum (albums.total_cards)' }),
  category: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  counts: z
    .object({ all: count, owned: count, missing: count, duplicateCards: count, extraCopies: count })
    .openapi({
      description:
        'Cartas de cada aba: Possuo inclui as repetidas; duplicateCards conta cartas e extraCopies, as cópias além da primeira (CCD019)',
    }),
  estimatedValue: z.string().openapi({
    example: '12785.00',
    description:
      'Soma da média de venda dos últimos 30 dias das cartas possuídas, em reais (regra da CCD007; CCD019 L10)',
  }),
  collectionAlbums: z
    .array(albumOption)
    .openapi({ description: 'Álbuns ativos da coleção, pelo título, para o seletor COLEÇÃO:' }),
});

const card = z.object({
  cardId: z.uuid(),
  number: z.string().nullable().openapi({ example: '01' }),
  name: z.string(),
  description: z.string().nullable().openapi({ example: 'Bélgica • Goleiro (GK)' }),
  variant: z.string().nullable().openapi({ description: 'Primeira variante da carta' }),
  frontImageUrl: z.string().nullable(),
  status: z.enum(CollectionCardStatus).openapi({ description: 'Carta sem marcação vem MISSING' }),
  quantity: count.openapi({ description: '0 na faltante' }),
  averagePrice: z.string().nullable().openapi({
    example: '380.00',
    description: 'Média das vendas dos últimos 30 dias, em reais; null sem venda',
  }),
});

const meta = z.object({ page: positive, pageSize: positive, total: count, totalPages: count });

const paths: RouteConfig[] = [
  {
    method: 'get',
    path: '/collections/me/albums/{albumId}',
    tags,
    security,
    summary: 'Cabeçalho do álbum da coleção do cliente, com as contagens das abas (CCD013)',
    request: { params: albumIdParamSchema },
    responses: { 200: { description: 'Álbum', ...json(z.object({ data: detail })) }, ...errors },
  },
  {
    method: 'get',
    path: '/collections/me/albums/{albumId}/cards',
    tags,
    security,
    summary: 'Cartas publicadas do álbum com o status na coleção do cliente (CCD013)',
    description: 'Ordem natural do número, 24 por página; a aba OWNED inclui as repetidas.',
    request: { params: albumIdParamSchema, query: listAlbumCardsQuerySchema },
    responses: {
      200: { description: 'Lista paginada', ...json(z.object({ data: z.array(card), meta })) },
      ...errors,
    },
  },
];

export function registerCollectionAlbumDetailDocs(registry: OpenAPIRegistry): void {
  paths.forEach((path) => registry.registerPath(path));
}
