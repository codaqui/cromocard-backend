import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { CollectionCardStatus } from '@/generated/prisma/enums';
import { z } from '@/lib/zod';

import {
  cardIdParamSchema,
  updateCollectionCardBodySchema,
} from './collection-card-marking.validator';

const count = z.number().int().min(0);
const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });

const marking = z.object({
  card: z.object({
    cardId: z.uuid(),
    status: z.enum(CollectionCardStatus),
    quantity: count.openapi({ description: 'OWNED com 1, DUPLICATE com 2 ou mais, MISSING com 0' }),
  }),
  album: z.object({
    albumId: z.uuid(),
    progressPercentage: z.number().min(0).max(100).openapi({ example: 81.48 }),
    counts: z
      .object({
        all: count,
        owned: count,
        missing: count,
        duplicateCards: count,
        extraCopies: count,
      })
      .openapi({
        description: 'As contagens das abas do detalhe do álbum (CCD013)',
      }),
  }),
});

const tags = ['Coleção'];
const security = [{ bearerAuth: [] }];

const accessErrors = {
  401: { description: 'Autenticação necessária' },
  403: { description: 'Só clientes e vendedores marcam cartas (L1)' },
  404: {
    description:
      'COLLECTION_CARD_NOT_FOUND: carta inexistente, não publicada, avulsa ou de álbum fora da coleção (L11)',
  },
};

const removalAction = (action: 'decrement' | 'remove', summary: string): RouteConfig => ({
  method: 'post',
  path: `/collections/me/cards/{cardId}/${action}`,
  tags,
  security,
  summary,
  description:
    'Com zero unidades, a carta fica MISSING, sem exclusão (ADR-086); recalcula o progresso do álbum na mesma transação.',
  request: { params: cardIdParamSchema },
  responses: {
    200: { description: 'Carta e álbum atualizados', ...json(z.object({ data: marking })) },
    400: { description: 'VALIDATION_ERROR: carta inválida' },
    ...accessErrors,
    422: { description: 'QUANTITY_ALREADY_ZERO: a carta já está com quantidade zero' },
  },
});

const paths: RouteConfig[] = [
  {
    method: 'patch',
    path: '/collections/me/cards/{cardId}',
    tags,
    security,
    summary: 'Marca a carta (CCD014) ou muda a quantidade dela (CCD017) na coleção do cliente',
    description:
      'Envie status ou quantity. Possuo grava 1 unidade, Falta zera e Repetida leva a 2; a quantidade, de 1 a 999, ' +
      'deixa a carta possuída (1) ou repetida (2 ou mais). Recalcula o progresso do álbum na mesma transação.',
    request: {
      params: cardIdParamSchema,
      body: { content: { 'application/json': { schema: updateCollectionCardBodySchema } } },
    },
    responses: {
      200: { description: 'Carta e álbum atualizados', ...json(z.object({ data: marking })) },
      400: {
        description:
          'VALIDATION_ERROR: carta inválida, status fora do enum, quantidade fora de 1 a 999 ou os dois campos juntos',
      },
      ...accessErrors,
      422: {
        description:
          'CARD_STATUS_UNCHANGED: a carta já está no status pedido; CARD_NOT_OWNED: quantidade numa carta faltante',
      },
    },
  },
  removalAction('decrement', 'Tira uma unidade da carta na coleção do cliente (CCD018, o "−")'),
  removalAction(
    'remove',
    'Remove todas as unidades da carta da coleção do cliente (CCD018, a lixeira)',
  ),
];

export function registerCollectionCardMarkingDocs(registry: OpenAPIRegistry): void {
  paths.forEach((path) => registry.registerPath(path));
}
