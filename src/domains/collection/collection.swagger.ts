import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { CollectionCardStatus } from '@/generated/prisma/enums';
import { z } from '@/lib/zod';

import { collectionSharingPaths } from './collection-sharing.swagger';
import {
  albumCategoriesQuerySchema,
  collectionAlbumParamsSchema,
  listCollectionAlbumsQuerySchema,
  listCollectionCardsQuerySchema,
  updateCollectionPrivacySchema,
} from './collection.validator';

const tags = ['Coleção'];
const security = [{ bearerAuth: [] }];
const accessErrors = {
  401: { description: 'Autenticação necessária' },
  403: { description: 'Só clientes e vendedores têm coleção; o administrador vai ao BackOffice' },
};

const notFound = { description: 'COLLECTION_NOT_FOUND: a coleção do cliente foi excluída' };

const count = z.number().int().min(0);
const positive = z.number().int().min(1);
const money = z
  .string()
  .openapi({ example: '1234.50', description: 'Valor em reais, com 2 casas' });
const percent = z.number().min(0).max(100).openapi({ example: 70.58 });
const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });

const cardTotals = z.object({
  total: count.openapi({ description: 'Soma do total de cartas dos álbuns ativos (L3)' }),
  owned: count,
  missing: count,
  extraCopies: count.openapi({ description: 'Cópias além da primeira das repetidas (L3)' }),
});

const summary = z.object({
  collector: z.object({
    firstName: z.string().openapi({ example: 'Elisa' }),
    memberSince: z.iso.date().openapi({ description: 'Data de cadastro no horário de Brasília' }),
  }),
  activeAlbums: count,
  averageProgress: percent.openapi({
    description: 'Média da porcentagem de cartas possuídas dos álbuns ativos, com 2 casas (L4)',
  }),
  cards: cardTotals,
  ownedLast7Days: count.openapi({
    description: 'Cartas possuídas marcadas nos últimos 7 dias ("+n esta semana", CCD008 R10)',
  }),
  estimatedValue: z.object({
    amount: money.openapi({ description: 'Soma do preço médio de 30 dias das cartas possuídas' }),
    variationPercent: z.number().nullable().openapi({
      example: 14.3,
      description: 'Contra os preços de 30 a 60 dias atrás; null sem eles',
    }),
  }),
  featuredAlbum: z
    .object({
      albumId: z.uuid(),
      title: z.string(),
      coverUrl: z.string().nullable(),
      ownedCards: count,
      totalCards: count,
      progressPercentage: percent.openapi({
        description:
          'Possuídas ÷ total × 100 (CCD014 R9), com 2 casas; 0 sem total e no máximo 100',
      }),
    })
    .nullable()
    .openapi({
      description: 'Favorito, ou o último com carta marcada, ou o último adicionado (L7)',
    }),
});

const reference = z.object({ id: z.uuid(), name: z.string() });

const card = z.object({
  cardId: z.uuid(),
  name: z.string(),
  frontImageUrl: z.string().nullable(),
  album: z.object({ id: z.uuid(), title: z.string() }),
  category: reference.nullable(),
  status: z.enum(CollectionCardStatus).openapi({ description: 'Carta sem marcação vem MISSING' }),
  quantity: count.openapi({ description: '0 na faltante' }),
  averagePrice: money.nullable().openapi({ description: 'Preço médio de 30 dias; null sem preço' }),
  lowestListingPrice: money
    .nullable()
    .openapi({ description: 'Menor anúncio ativo, só na faltante (L6); null sem anúncio' }),
});

const cardsMeta = z.object({
  page: positive,
  pageSize: positive,
  total: count,
  totalPages: count,
  counts: z.object({ all: count, owned: count, missing: count, duplicateCards: count }).openapi({
    description:
      'Cartas que cada aba lista (L13). Podem diferir dos cards do resumo, que somam o total dos álbuns e as cópias extras',
  }),
  categories: z.array(reference).openapi({ description: 'Categorias dos álbuns ativos' }),
});

const album = z.object({
  albumId: z.uuid(),
  title: z.string(),
  coverUrl: z.string().nullable(),
  publisher: z.string().nullable(),
  description: z.string().nullable(),
  year: z.number().int().nullable(),
  category: reference.nullable(),
  totalCards: count,
  ownedCards: count.openapi({ description: 'Cartas possuídas ou repetidas, uma vez cada' }),
  missingCards: count.openapi({ description: 'Total do álbum menos as possuídas' }),
  extraCopies: count.openapi({ description: 'Cópias além da primeira ("a mais")' }),
  progressPercentage: percent,
  estimatedValue: money.openapi({
    description: 'Soma do preço médio de 30 dias (vendas) das possuídas',
  }),
});

const privacy = z.object({
  isPublic: z
    .boolean()
    .openapi({ description: 'false: só o dono vê os álbuns e as cartas (CCD012, L5)' }),
});

const albumCategory = z.object({
  id: z.uuid(),
  name: z.string().openapi({ example: 'Brasil' }),
  parentCategoryId: z.uuid().nullable(),
  ownedCount: count.openapi({ description: 'Figurinhas possuídas ou repetidas da opção (R7)' }),
});

const paths: RouteConfig[] = [
  {
    method: 'get',
    path: '/collections/me/summary',
    tags,
    security,
    summary: 'Resumo da coleção do cliente para o Início (CCD007)',
    description: 'A coleção nasce na primeira chamada; sem álbum, os contadores vêm zerados (L2).',
    responses: {
      200: { description: 'Resumo da coleção', ...json(z.object({ data: summary })) },
      ...accessErrors,
      404: notFound,
    },
  },
  {
    method: 'get',
    path: '/collections/me/cards',
    tags,
    security,
    summary: 'Principais itens da coleção, pelo maior valor (CCD007)',
    description:
      'Ordena pelo maior valor (preço médio de 30 dias; na faltante, o menor anúncio ativo) e pagina no banco.',
    request: { query: listCollectionCardsQuerySchema },
    responses: {
      200: {
        description: 'Cartas da aba, 8 por página',
        ...json(z.object({ data: z.array(card), meta: cardsMeta })),
      },
      400: { description: 'VALIDATION_ERROR: aba, busca, categoria, álbum ou paginação inválida' },
      ...accessErrors,
      404: notFound,
    },
  },
  {
    method: 'get',
    path: '/collections/me/privacy',
    tags,
    security,
    summary: 'Privacidade da coleção do cliente (CCD051)',
    description: 'Sem coleção, vale o default do DER: privada.',
    responses: {
      200: { description: 'Privacidade atual', ...json(z.object({ data: privacy })) },
      ...accessErrors,
    },
  },
  {
    method: 'patch',
    path: '/collections/me/privacy',
    tags,
    security,
    summary: 'Liga ou desliga "Coleção pública" (CCD051)',
    description: 'Grava na hora (L5); cria a coleção se ela ainda não existir.',
    request: { body: json(updateCollectionPrivacySchema) },
    responses: {
      200: { description: 'Privacidade gravada', ...json(z.object({ data: privacy })) },
      400: { description: 'VALIDATION_ERROR: isPublic precisa ser booleano' },
      ...accessErrors,
    },
  },
  {
    method: 'get',
    path: '/collections/me/categories',
    tags,
    security,
    summary: 'Seleções e times de um álbum da coleção (CCD034)',
    description:
      'Subcategorias da franquia do álbum com cartas nele, na ordem da CCD104, com a quantidade possuída de cada uma.',
    request: { query: albumCategoriesQuerySchema },
    responses: {
      200: {
        description: 'Opções do filtro Seleção',
        ...json(z.object({ data: z.array(albumCategory) })),
      },
      400: { description: 'VALIDATION_ERROR: álbum ausente ou inválido' },
      ...accessErrors,
      404: { description: 'ALBUM_NOT_FOUND: o álbum não está na coleção do cliente' },
    },
  },
];

const albumsPath: RouteConfig = {
  method: 'get',
  path: '/collections/me/albums',
  tags,
  security,
  summary: 'Álbuns da coleção do cliente para Meus álbuns (CCD008)',
  description: 'Lista inteira, sem paginação, com os contadores e o valor estimado de cada álbum.',
  request: { query: listCollectionAlbumsQuerySchema },
  responses: {
    200: { description: 'Álbuns na ordem pedida', ...json(z.object({ data: z.array(album) })) },
    400: { description: 'VALIDATION_ERROR: ordem fora de recent, progress ou name' },
    ...accessErrors,
    404: notFound,
  },
};

const removeAlbumPath: RouteConfig = {
  method: 'delete',
  path: '/collections/me/albums/{albumId}',
  tags,
  security,
  summary: 'Remove o álbum da coleção do cliente, com as marcações das cartas (CCD011)',
  description:
    'Exclusão lógica do vínculo (progresso zerado) e das marcações das cartas do álbum, numa transação. O álbum continua no catálogo.',
  request: { params: collectionAlbumParamsSchema },
  responses: {
    204: { description: 'Álbum removido da coleção' },
    400: { description: 'VALIDATION_ERROR: o id do álbum não é uuid' },
    ...accessErrors,
    404: {
      description:
        'COLLECTION_ALBUM_NOT_FOUND: o álbum não está na coleção ou já foi removido; COLLECTION_NOT_FOUND: a coleção foi excluída',
    },
  },
};

export function registerCollectionDocs(registry: OpenAPIRegistry): void {
  [...paths, albumsPath, removeAlbumPath, ...collectionSharingPaths].forEach((path) =>
    registry.registerPath(path),
  );
}
