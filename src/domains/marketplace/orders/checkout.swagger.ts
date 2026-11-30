import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { addressResponseSchema } from '@/domains/users/addresses/addresses.swagger';
import { z } from '@/lib/zod';

import { listingIdParamSchema, shippingQuoteSchema } from './checkout.validator';

const tags = ['Marketplace - Checkout'];
const security = [{ bearerAuth: [] }];
const money = z.string().openapi({ example: '1750.00' });
const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });

const checkout = z.object({
  listing: z.object({
    id: z.uuid(),
    price: money,
    card: z.object({
      id: z.uuid(),
      name: z.string(),
      number: z.string().nullable(),
      frontImageUrl: z.string().nullable(),
      albumTitle: z.string().nullable(),
    }),
    condition: z.object({ name: z.string() }).nullable(),
    seller: z.object({
      id: z.uuid(),
      username: z.string().nullable(),
      location: z.object({ city: z.string(), state: z.string() }).nullable(),
    }),
  }),
  addresses: z.array(addressResponseSchema),
  defaultAddressId: z
    .uuid()
    .nullable()
    .openapi({ description: 'O principal, que vem escolhido (L8)' }),
  cpfRequired: z.boolean().openapi({ description: 'true quando o cadastro não tem CPF (R7)' }),
});

const option = z.object({
  serviceId: z.string().openapi({ example: '2' }),
  carrier: z.enum(['Correios', 'Jadlog']),
  service: z.string().openapi({ example: 'SEDEX' }),
  price: money,
  deliveryDays: z.number().int().min(1),
});

const unavailable = {
  description: 'LISTING_UNAVAILABLE (pausado, encerrado ou esgotado) ou OWN_LISTING',
};
const commonErrors = {
  401: { description: 'UNAUTHORIZED' },
  403: {
    description: 'ACCOUNT_INACTIVE (conta suspensa ou bloqueada) ou FORBIDDEN (administrador)',
  },
};

const paths: RouteConfig[] = [
  {
    method: 'get',
    path: '/listings/{id}/checkout',
    tags,
    security,
    summary: 'Dados do checkout: anúncio, endereços do comprador e se falta o CPF (CCD072)',
    request: { params: listingIdParamSchema },
    responses: {
      200: { description: 'Checkout', ...json(z.object({ data: checkout })) },
      ...commonErrors,
      404: { description: 'LISTING_NOT_FOUND' },
      422: unavailable,
    },
  },
  {
    method: 'post',
    path: '/listings/{id}/shipping-quotes',
    tags,
    security,
    summary: 'Cota o frete de Correios e Jadlog para um endereço do comprador (CCD072)',
    request: { params: listingIdParamSchema, body: json(shippingQuoteSchema) },
    responses: {
      200: { description: 'Opções de frete', ...json(z.object({ data: z.array(option) })) },
      400: { description: 'VALIDATION_ERROR' },
      ...commonErrors,
      404: { description: 'LISTING_NOT_FOUND ou ADDRESS_NOT_FOUND' },
      422: {
        description:
          'NO_SHIPPING_AVAILABLE, SELLER_WITHOUT_ADDRESS, LISTING_UNAVAILABLE ou OWN_LISTING',
      },
      502: { description: 'SHIPPING_PROVIDER_ERROR' },
    },
  },
];

export function registerCheckoutDocs(registry: OpenAPIRegistry): void {
  paths.forEach((path) => registry.registerPath(path));
}
