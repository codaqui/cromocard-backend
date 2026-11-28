import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { z } from '@/lib/zod';

import { createOrderSchema } from './orders.validator';

const tags = ['Marketplace - Pedidos'];
const security = [{ bearerAuth: [] }];
const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });

export const orderResultSchema = z.object({
  id: z.uuid(),
  code: z.number().int().openapi({ example: 1, description: 'Exibido como #PED-00001 (ADR-076)' }),
  status: z.enum(['AWAITING_PAYMENT', 'PAID', 'SHIPPED', 'DELIVERED', 'COMPLETED', 'CANCELED']),
  cardName: z.string().openapi({ example: 'Lionel Messi' }),
  totalAmount: z.string().openapi({ example: '1788.40' }),
  cancelReason: z.string().nullable(),
  listingId: z.uuid(),
});

export const ordersPaths: RouteConfig[] = [
  {
    method: 'post',
    path: '/orders',
    tags,
    security,
    summary: 'Cria o pedido, reserva a carta por 30 minutos e abre a sessão da Stripe (CCD072)',
    request: { body: json(createOrderSchema) },
    responses: {
      201: {
        description: 'Pedido criado e URL da página de pagamento',
        ...json(z.object({ data: z.object({ order: orderResultSchema, checkoutUrl: z.url() }) })),
      },
      400: { description: 'VALIDATION_ERROR: CPF ausente ou inválido (campo cpf)' },
      401: { description: 'UNAUTHORIZED' },
      403: { description: 'ACCOUNT_INACTIVE ou FORBIDDEN' },
      404: { description: 'LISTING_NOT_FOUND ou ADDRESS_NOT_FOUND' },
      409: { description: 'CPF_IN_USE' },
      422: {
        description:
          'LISTING_UNAVAILABLE, OWN_LISTING, NO_SHIPPING_AVAILABLE ou SELLER_WITHOUT_ADDRESS',
      },
      502: { description: 'SHIPPING_PROVIDER_ERROR ou PAYMENT_PROVIDER_ERROR' },
    },
  },
];

export function registerOrdersDocs(registry: OpenAPIRegistry): void {
  ordersPaths.forEach((path) => registry.registerPath(path));
}
