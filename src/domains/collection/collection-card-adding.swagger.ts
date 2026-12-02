import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { CollectionCardStatus } from '@/generated/prisma/enums';
import { z } from '@/lib/zod';

import { addCardBodySchema } from './collection-card-adding.validator';
import { cardIdParamSchema } from './collection-card-marking.validator';

const count = z.number().int().min(0);
const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });

const collectionCard = z.object({
  cardId: z.uuid(),
  status: z.enum(CollectionCardStatus),
  quantity: count.openapi({ description: 'OWNED com 1, DUPLICATE com 2 ou mais, MISSING com 0' }),
});

const addedCard = z.object({
  card: collectionCard,
  album: z
    .object({
      albumId: z.uuid(),
      progressPercentage: z.number().min(0).max(100).openapi({ example: 81.48 }),
      counts: z.object({
        all: count,
        owned: count,
        missing: count,
        duplicateCards: count,
        extraCopies: count,
      }),
    })
    .nullable()
    .openapi({ description: 'O álbum da carta depois de adicionar; null para a carta avulsa' }),
});

const access = {
  401: { description: 'Autenticação necessária' },
  403: { description: 'Só clientes e vendedores têm coleção (L8)' },
};

const paths: RouteConfig[] = [
  {
    method: 'post',
    path: '/collections/me/cards',
    tags: ['Coleção'],
    security: [{ bearerAuth: [] }],
    summary: 'Adiciona a carta à coleção do cliente, com a quantidade (CCD022, CCD036)',
    description:
      'Grava a carta com a quantidade informada (padrão 1): OWNED com 1, DUPLICATE com 2 ou mais. Restaura a linha excluída e trata a faltante como nova, põe ou restaura o álbum dela na coleção e recalcula o progresso na mesma transação.',
    request: { body: json(addCardBodySchema) },
    responses: {
      201: { description: 'Carta adicionada', ...json(z.object({ data: addedCard })) },
      400: { description: 'VALIDATION_ERROR: carta inválida ou quantidade fora de 1 a 999' },
      ...access,
      404: {
        description:
          'CARD_NOT_FOUND: carta inexistente, excluída, em rascunho ou de álbum inativo ou excluído (L9)',
      },
      409: {
        description:
          'CARD_ALREADY_IN_COLLECTION: a carta já está na coleção como possuída ou repetida (L2)',
      },
    },
  },
  {
    method: 'get',
    path: '/collections/me/cards/{cardId}',
    tags: ['Coleção'],
    security: [{ bearerAuth: [] }],
    summary: 'Diz se a carta está na coleção do cliente (CCD022)',
    description:
      'A carta fora da coleção (sem linha, excluída ou faltante) vem como MISSING com 0.',
    request: { params: cardIdParamSchema },
    responses: {
      200: {
        description: 'Estado da carta na coleção',
        ...json(z.object({ data: collectionCard })),
      },
      400: { description: 'VALIDATION_ERROR: carta inválida' },
      ...access,
    },
  },
];

export function registerCollectionCardAddingDocs(registry: OpenAPIRegistry): void {
  paths.forEach((path) => registry.registerPath(path));
}
