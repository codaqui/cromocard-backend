import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { z } from '@/lib/zod';

import { albumIdParamSchema } from './collection-album-detail.validator';

const count = z.number().int().min(0);
const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });

const reset = z.object({
  albumId: z.uuid(),
  resetCards: count.openapi({ example: 50, description: 'Marcações excluídas logicamente' }),
  counts: z
    .object({ all: count, owned: count, missing: count, duplicateCards: count, extraCopies: count })
    .openapi({ description: 'As contagens das abas do detalhe do álbum depois do reset' }),
});

const paths: RouteConfig[] = [
  {
    method: 'post',
    path: '/collections/me/albums/{albumId}/reset',
    tags: ['Coleção'],
    security: [{ bearerAuth: [] }],
    summary: 'Reseta o progresso do álbum na coleção do cliente (CCD035)',
    description:
      'Exclui logicamente todas as marcações das cartas do álbum e zera o progresso; o álbum continua na coleção.',
    request: { params: albumIdParamSchema },
    responses: {
      200: { description: 'Álbum resetado', ...json(z.object({ data: reset })) },
      400: { description: 'VALIDATION_ERROR: álbum inválido' },
      401: { description: 'Autenticação necessária' },
      403: { description: 'Só clientes e vendedores têm coleção (L4)' },
      404: { description: 'COLLECTION_ALBUM_NOT_FOUND: o álbum não está na coleção do cliente' },
      422: { description: 'ALBUM_HAS_NO_MARKINGS: o álbum não tem carta possuída (L1)' },
    },
  },
];

export function registerCollectionAlbumResetDocs(registry: OpenAPIRegistry): void {
  paths.forEach((path) => registry.registerPath(path));
}
