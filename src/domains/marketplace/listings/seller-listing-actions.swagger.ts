import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { z } from '@/lib/zod';

import { listingIdParamsSchema, updateListingSchema } from './seller-listings.validator';

const tags = ['Marketplace - Anúncios do vendedor'];
const security = [{ bearerAuth: [] }];
const money = z.string().openapi({ example: '1850.00' });
const request = { params: listingIdParamsSchema };
const commonErrors = {
  401: { description: 'Autenticação necessária' },
  403: { description: 'Apenas vendedores' },
  404: { description: 'LISTING_NOT_FOUND: inexistente, excluído ou de outro vendedor' },
};

const sellerListing = z.object({
  id: z.uuid(),
  status: z.enum(['ACTIVE', 'PAUSED', 'CLOSED']),
  soldOut: z.boolean(),
  price: money,
  availableQuantity: z.number().int(),
  createdAt: z.iso.datetime(),
  card: z.object({
    id: z.uuid(),
    name: z.string(),
    frontImageUrl: z.string().nullable(),
    album: z.object({ title: z.string() }).nullable(),
  }),
  condition: z.object({ id: z.uuid(), name: z.string() }).nullable(),
});

const sellerListingDetail = sellerListing.extend({
  description: z.string().nullable(),
  platformFee: money,
  netAmount: money,
  updatedAt: z.iso.datetime(),
  photos: z.array(z.object({ url: z.string(), sortOrder: z.number().int() })),
});

const json = (description: string, schema: z.ZodType) => ({
  description,
  content: { 'application/json': { schema: z.object({ data: schema }) } },
});

const sellerListingActionsPaths: RouteConfig[] = [
  {
    method: 'get',
    path: '/me/listings/{id}',
    tags,
    security,
    summary: 'Detalhe do anúncio do vendedor para o modal de edição (CCD085)',
    request,
    responses: {
      200: json('Anúncio com descrição, fotos, taxa, líquido e última edição', sellerListingDetail),
      ...commonErrors,
    },
  },
  {
    method: 'patch',
    path: '/me/listings/{id}',
    tags,
    security,
    summary:
      'Edita condição, preço, quantidade, descrição e fotos do anúncio; a carta não muda (CCD085)',
    description:
      'Substitui os dados editáveis: conditionId, price e availableQuantity são obrigatórios. description e photoUrls são opcionais: ausentes não mudam, description vazia apaga o texto e photoUrls substitui as fotos na ordem enviada.',
    request: {
      ...request,
      body: { content: { 'application/json': { schema: updateListingSchema } } },
    },
    responses: {
      200: json('Anúncio atualizado', sellerListingDetail),
      400: {
        description:
          'VALIDATION_ERROR: preço inválido, condição ausente, quantidade fora de 1 a 99, mais de 4 fotos ou foto de outro vendedor',
      },
      ...commonErrors,
      404: {
        description:
          'LISTING_NOT_FOUND: inexistente, excluído ou de outro vendedor; CARD_CONDITION_NOT_FOUND: condição fora do catálogo',
      },
      422: { description: 'INVALID_LISTING_STATUS: só anúncio ativo ou pausado' },
    },
  },
  {
    method: 'delete',
    path: '/me/listings/{id}',
    tags,
    security,
    summary: 'Exclui o anúncio (soft delete) (CCD086)',
    request,
    responses: {
      204: { description: 'Anúncio excluído' },
      ...commonErrors,
      422: {
        description:
          'INVALID_LISTING_STATUS ou LISTING_HAS_OPEN_ORDERS: pedido aguardando pagamento, pago, enviado ou entregue',
      },
    },
  },
  {
    method: 'post',
    path: '/me/listings/{id}/pause',
    tags,
    security,
    summary: 'Pausa o anúncio ativo, que sai do marketplace (CCD087)',
    request,
    responses: {
      200: json('Anúncio pausado', sellerListing),
      ...commonErrors,
      422: {
        description:
          'INVALID_LISTING_STATUS ou LISTING_HAS_PENDING_ORDER: pedido aguardando pagamento',
      },
    },
  },
  {
    method: 'post',
    path: '/me/listings/{id}/reactivate',
    tags,
    security,
    summary: 'Reativa o anúncio pausado; sem estoque, ele fica esgotado (CCD088)',
    request,
    responses: {
      200: json('Anúncio reativado', sellerListing),
      ...commonErrors,
      422: {
        description:
          'INVALID_LISTING_STATUS ou ACCOUNT_RESTRICTED: conta de recebimento fora de READY',
      },
    },
  },
];

export function registerSellerListingActionsDocs(registry: OpenAPIRegistry): void {
  sellerListingActionsPaths.forEach((path) => registry.registerPath(path));
}
