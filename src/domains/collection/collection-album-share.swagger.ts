import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { z } from '@/lib/zod';

import { albumIdParamSchema } from './collection-album-detail.validator';
import {
  sharedAlbumParamsSchema,
  updateAlbumShareBodySchema,
} from './collection-album-share.validator';

const tags = ['Coleção'];
const security = [{ bearerAuth: [] }];
const count = z.number().int().min(0);
const reais = z.string().openapi({ example: '4250.00' });
const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });

const cardSummary = z.object({
  cardId: z.uuid(),
  name: z.string().openapi({ example: 'Lionel Messi' }),
  number: z.string().nullable().openapi({ example: '10' }),
  frontImageUrl: z.string().nullable(),
});

const shareCard = z.object({
  albumId: z.uuid(),
  title: z.string().openapi({ example: 'Copa do Mundo 2026' }),
  coverUrl: z.string().nullable(),
  totalCards: count.openapi({ description: 'Total de cartas do álbum (albums.total_cards)' }),
  username: z.string().nullable().openapi({
    example: 'elisa.raras',
    description: 'O "Colecionador: @…" e o caminho do link; null pede para definir no Perfil (R16)',
  }),
  counts: z
    .object({ all: count, owned: count, missing: count, duplicateCards: count, extraCopies: count })
    .openapi({ description: 'As contagens do cabeçalho do álbum (CCD013, CCD019)' }),
  estimatedValue: reais.openapi({
    example: '12785.00',
    description: 'Soma da média de venda dos últimos 30 dias das cartas possuídas (R14, CCD007)',
  }),
  highlights: z.array(cardSummary.extend({ averagePrice: reais })).openapi({
    description: 'Até 3 cartas possuídas de maior média de venda; empate pelo número (R14, L4)',
  }),
  updatedAt: z.iso.datetime().openapi({
    description: 'Última mudança do álbum na coleção (user_albums.updated_at, R15)',
  }),
});

const share = shareCard.extend({
  collectionPublic: z.boolean().openapi({
    description: 'collections.is_public: privada desabilita o link e as redes (R16, L7)',
  }),
  showMissingOnShare: z.boolean().openapi({
    description: 'Mostrar as cartas faltantes na página do link (R8, ADR-088)',
  }),
});

const sharedAlbum = shareCard.extend({
  missingCards: z.array(cardSummary).nullable().openapi({
    description: 'Todas as faltantes pela ordem do número; null com a opção desligada (R9)',
  }),
});

const ownErrors = {
  400: { description: 'VALIDATION_ERROR: álbum fora do formato uuid ou corpo inválido' },
  401: { description: 'Autenticação necessária' },
  403: { description: 'Só clientes e vendedores compartilham; o administrador recebe 403 (L11)' },
  404: { description: 'COLLECTION_ALBUM_NOT_FOUND: o álbum não está na coleção do cliente' },
};

const shareResponse = { description: 'Cartão do compartilhar', ...json(z.object({ data: share })) };

const ownPaths: RouteConfig[] = [
  {
    method: 'get',
    path: '/collections/me/albums/{albumId}/share',
    tags,
    security,
    summary: 'Cartão do progresso do álbum para compartilhar (CCD020)',
    request: { params: albumIdParamSchema },
    responses: { 200: shareResponse, ...ownErrors },
  },
  {
    method: 'patch',
    path: '/collections/me/albums/{albumId}/share',
    tags,
    security,
    summary: 'Liga ou desliga as cartas faltantes na página do link do álbum (CCD020)',
    request: { params: albumIdParamSchema, body: json(updateAlbumShareBodySchema) },
    responses: { 200: shareResponse, ...ownErrors },
  },
];

const sharedPath: RouteConfig = {
  method: 'get',
  path: '/collections/shared/{username}/albums/{albumId}',
  tags,
  summary: 'Página pública do progresso do álbum, sem login (CCD020)',
  request: { params: sharedAlbumParamsSchema },
  responses: {
    200: { description: 'Progresso do álbum', ...json(z.object({ data: sharedAlbum })) },
    400: { description: 'VALIDATION_ERROR: nome de usuário ou álbum fora do formato' },
    404: {
      description:
        'SHARED_ALBUM_NOT_FOUND: usuário inexistente ou fora do ar, álbum fora da coleção ou coleção privada (R16, L12)',
    },
  },
};

export function registerCollectionAlbumShareDocs(registry: OpenAPIRegistry): void {
  ownPaths.forEach((path) => registry.registerPath(path));
}

export function registerSharedAlbumDocs(registry: OpenAPIRegistry): void {
  registry.registerPath(sharedPath);
}
