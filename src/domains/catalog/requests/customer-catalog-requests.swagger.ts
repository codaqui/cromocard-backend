import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { CatalogRequestType, RequestStatus } from '@/generated/prisma/enums';
import { z } from '@/lib/zod';

import {
  createCatalogRequestSchema,
  listMyCatalogRequestsQuerySchema,
} from './customer-catalog-requests.validator';

const tags = ['Catálogo - Solicitações do cliente'];
const security = [{ bearerAuth: [] }];
const accessErrors = {
  401: { description: 'Autenticação necessária' },
  403: { description: 'Só clientes e vendedores solicitam; o administrador cadastra direto' },
};

const count = z.number().int().min(0);
const positive = z.number().int().min(1);
const reference = z.object({ id: z.uuid(), name: z.string() });

const options = z.object({
  albums: z.array(
    z.object({
      id: z.uuid(),
      title: z.string().openapi({ example: 'Copa do Mundo 2026' }),
      publisher: z.string().nullable().openapi({ example: 'Panini' }),
      franchise: reference
        .nullable()
        .openapi({ description: 'Franquia raiz do álbum, que a carta herda (ADR-064)' }),
    }),
  ),
  categories: z.array(reference).openapi({ description: 'Categorias padrão, na ordem da CCD104' }),
  rarities: z.array(reference),
  languages: z.array(reference.extend({ code: z.string().openapi({ example: 'pt-BR' }) })),
  publishers: z
    .array(z.string())
    .openapi({ description: 'Editoras já usadas nos álbuns, para sugerir (CCD010)' }),
});

const myRequest = z.object({
  id: z.uuid(),
  code: z.string().openapi({ example: '#SOL-1A2B' }),
  type: z.enum(CatalogRequestType),
  status: z.enum(RequestStatus),
  name: z.string().openapi({
    example: 'Lionel Messi - Golden Ball',
    description: 'Nome da carta ou título do álbum',
  }),
  number: z.string().nullable(),
  imageUrl: z.string().nullable(),
  album: z.string().nullable().openapi({ description: 'Título do álbum sugerido para a carta' }),
  category: z.string().nullable().openapi({ description: 'Nome da franquia gravada' }),
  createdAt: z.iso.datetime(),
});

const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
const meta = z.object({ page: positive, pageSize: positive, total: count, totalPages: count });

const requestPaths: RouteConfig[] = [
  {
    method: 'get',
    path: '/catalog-requests/options',
    tags,
    security,
    summary:
      'Opções dos formulários de solicitar carta e álbum: álbuns, franquias, raridades, idiomas e editoras (CCD023, CCD010)',
    responses: {
      200: { description: 'Opções', ...json(z.object({ data: options })) },
      ...accessErrors,
    },
  },
  {
    method: 'post',
    path: '/catalog-requests',
    tags,
    security,
    summary:
      'Solicita o cadastro de uma carta (CCD023) ou de um álbum (CCD010), que entra na fila de análise',
    request: { body: json(createCatalogRequestSchema) },
    responses: {
      201: {
        description: 'Solicitação gravada como pendente',
        ...json(z.object({ data: myRequest })),
      },
      400: { description: 'VALIDATION_ERROR: campo obrigatório ausente ou inválido' },
      ...accessErrors,
      422: { description: 'INVALID_REFERENCE: álbum, franquia, raridade ou idioma indisponível' },
    },
  },
];

const myRequestsPath: RouteConfig = {
  method: 'get',
  path: '/me/catalog-requests',
  tags,
  security,
  summary: 'Lista as solicitações do cliente, da mais nova à mais antiga (CCD023)',
  request: { query: listMyCatalogRequestsQuerySchema },
  responses: {
    200: {
      description: 'Lista paginada; `meta.total` conta todas as solicitações do cliente',
      ...json(z.object({ data: z.array(myRequest), meta })),
    },
    400: { description: 'VALIDATION_ERROR: paginação inválida' },
    ...accessErrors,
  },
};

export function registerCustomerCatalogRequestsDocs(registry: OpenAPIRegistry): void {
  requestPaths.forEach((path) => registry.registerPath(path));
}

export function registerMyCatalogRequestsDocs(registry: OpenAPIRegistry): void {
  registry.registerPath(myRequestsPath);
}
