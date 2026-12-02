import type { RouteConfig } from '@asteasolutions/zod-to-openapi';

import { CollectionCardStatus } from '@/generated/prisma/enums';
import { z } from '@/lib/zod';

import {
  sharedAlbumCardsParamsSchema,
  sharedAlbumCardsQuerySchema,
  sharedCollectionParamsSchema,
  updateCollectionPrivacySchema,
} from './collection.validator';

const tags = ['Coleção'];
const security = [{ bearerAuth: [] }];
const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
const count = z.number().int().min(0);
const positive = z.number().int().min(1);

const accessErrors = {
  401: { description: 'Autenticação necessária' },
  403: { description: 'Só clientes e vendedores compartilham a coleção (L1)' },
  404: { description: 'COLLECTION_NOT_FOUND: a coleção do cliente foi excluída' },
};

const profileNotFound = {
  description: 'PROFILE_NOT_FOUND: usuário inexistente, excluído, suspenso ou bloqueado (R15)',
};

const sharing = z.object({
  isPublic: z.boolean().openapi({ description: 'Coleção pública (R8), o mesmo de Configurações' }),
  shareLink: z
    .string()
    .nullable()
    .openapi({ example: 'ana.colecionadora', description: 'null enquanto o link não foi gerado' }),
  username: z.string().nullable().openapi({ description: 'null sem nome de usuário (R14)' }),
});

const sharingResponse = {
  description: 'Estado do compartilhamento',
  ...json(z.object({ data: sharing })),
};

const sharedCollection = z.object({
  owner: z.object({ id: z.uuid(), username: z.string().openapi({ example: 'ana.colecionadora' }) }),
  isPublic: z.boolean().openapi({ description: 'false: o perfil aparece sem os álbuns (L12)' }),
  albums: z.array(
    z.object({
      albumId: z.uuid(),
      title: z.string(),
      coverUrl: z.string().nullable(),
      totalCards: count,
      ownedCards: count.openapi({ description: 'Cartas possuídas ou repetidas, uma vez cada' }),
      progressPercentage: z.number().openapi({ example: 81.48 }),
    }),
  ),
});

const sharedCard = z.object({
  cardId: z.uuid(),
  name: z.string(),
  frontImageUrl: z.string().nullable(),
  status: z.enum(CollectionCardStatus).openapi({ description: 'Carta sem marcação vem MISSING' }),
  quantity: count.openapi({ description: '0 na faltante' }),
});

const meta = z.object({ page: positive, pageSize: positive, total: count, totalPages: count });

const ownerPaths: RouteConfig[] = [
  {
    method: 'get',
    path: '/collections/me/sharing',
    tags,
    security,
    summary: 'Estado do compartilhamento da coleção (CCD012)',
    responses: { 200: sharingResponse, ...accessErrors },
  },
  {
    method: 'patch',
    path: '/collections/me',
    tags,
    security,
    summary: 'Liga ou desliga a coleção pública (CCD012 R8, CCD051)',
    request: { body: json(updateCollectionPrivacySchema) },
    responses: {
      200: sharingResponse,
      400: { description: 'VALIDATION_ERROR: isPublic ausente ou não booleano' },
      ...accessErrors,
    },
  },
  {
    method: 'post',
    path: '/collections/me/share-link',
    tags,
    security,
    summary: 'Gera o link /u/<nome de usuário> da coleção (CCD012 R3)',
    description:
      'Idempotente: grava o nome de usuário atual e devolve o mesmo link ao gerar de novo.',
    responses: {
      200: sharingResponse,
      ...accessErrors,
      422: {
        description:
          'COLLECTION_PRIVATE: a coleção está privada · USERNAME_REQUIRED: o cliente não tem nome de usuário',
      },
    },
  },
];

const publicPaths: RouteConfig[] = [
  {
    method: 'get',
    path: '/collections/shared/{username}',
    tags,
    summary: 'Página pública /u/<nome de usuário> (CCD012 R9)',
    description: 'Sem login. Com a coleção privada, devolve o dono sem os álbuns (L12).',
    request: { params: sharedCollectionParamsSchema },
    responses: {
      200: { description: 'Dono e álbuns', ...json(z.object({ data: sharedCollection })) },
      404: profileNotFound,
    },
  },
  {
    method: 'get',
    path: '/collections/shared/{username}/albums/{albumId}/cards',
    tags,
    summary: 'Cartas de um álbum da coleção pública, com a marcação do dono (CCD012 R9)',
    description: 'Sem login e sem preço. Álbum fora da coleção devolve a lista vazia.',
    request: { params: sharedAlbumCardsParamsSchema, query: sharedAlbumCardsQuerySchema },
    responses: {
      200: {
        description: 'Cartas do álbum, 24 por página',
        ...json(z.object({ data: z.array(sharedCard), meta })),
      },
      400: { description: 'VALIDATION_ERROR: álbum ou paginação inválida' },
      404: {
        description: `${profileNotFound.description} · COLLECTION_NOT_FOUND: a coleção está privada`,
      },
    },
  },
];

export const collectionSharingPaths: RouteConfig[] = [...ownerPaths, ...publicPaths];
