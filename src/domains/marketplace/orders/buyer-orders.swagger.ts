import type { RouteConfig } from '@asteasolutions/zod-to-openapi';

import { z } from '@/lib/zod';

import { listOrdersQuerySchema } from './orders.validator';

const tags = ['Marketplace - Pedidos'];
const security = [{ bearerAuth: [] }];
const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });

const STATUSES = [
  'AWAITING_PAYMENT',
  'PAID',
  'SHIPPED',
  'DELIVERED',
  'COMPLETED',
  'CANCELED',
] as const;
const instant = z.iso.datetime().nullable();
const money = (example: string) => z.string().openapi({ example });

const orderListItemSchema = z.object({
  id: z.uuid(),
  code: z.number().int().openapi({ example: 42, description: 'Exibido como #PED-00042 (ADR-076)' }),
  status: z.enum(STATUSES),
  createdAt: z.iso.datetime(),
  totalAmount: money('1788.40'),
  card: z.object({ name: z.string(), frontImageUrl: z.string().nullable() }),
  seller: z.object({ username: z.string().nullable(), name: z.string() }),
});

const countsSchema = z.object(
  Object.fromEntries(['ALL', ...STATUSES].map((status) => [status, z.number().int()])),
);

export const orderDetailSchema = orderListItemSchema.extend({
  cardName: z.string(),
  listingId: z.uuid(),
  itemsAmount: money('1750.00'),
  shippingAmount: money('38.40'),
  shippingMethod: z.string().openapi({ example: 'Correios SEDEX' }),
  trackingCode: z.string().nullable(),
  trackingUrl: z.string().nullable(),
  cancelReason: z.string().nullable(),
  card: z.object({
    name: z.string(),
    number: z.string().nullable(),
    frontImageUrl: z.string().nullable(),
    albumName: z.string().nullable(),
    condition: z.string().nullable(),
  }),
  seller: z.object({
    username: z.string().nullable(),
    name: z.string(),
    city: z.string().nullable(),
    state: z.string().nullable(),
  }),
  buyerName: z.string(),
  shippingAddress: z.object({
    street: z.string(),
    number: z.string(),
    complement: z.string().nullable(),
    neighborhood: z.string(),
    city: z.string(),
    state: z.string(),
    zipCode: z.string(),
  }),
  timeline: z.object({
    paidAt: instant,
    shippedAt: instant,
    deliveredAt: instant,
    releasedAt: instant,
  }),
  releaseAt: instant.openapi({
    description:
      'Só no pedido entregue, sem transferência e sem problema relatado: entrega + PAYMENT_RELEASE_DAYS',
  }),
  canConfirmReceipt: z.boolean().openapi({
    description: 'Entregue e ainda sem transferência, mesmo com problema relatado (CCD110)',
  }),
  canReportProblem: z.boolean().openapi({
    description: 'Enviado ou entregue, sem transferência e sem problema relatado (CCD110)',
  }),
  problemReportedAt: instant.openapi({ description: 'Data do relato de problema (CCD110)' }),
  refunded: z.boolean(),
  refundedAt: instant,
});

export const buyerOrdersListPath: RouteConfig = {
  method: 'get',
  path: '/orders',
  tags,
  security,
  summary:
    'Meus pedidos: compras do usuário, das mais recentes, 20 por página, com as contagens por status (CCD077)',
  request: { query: listOrdersQuerySchema },
  responses: {
    200: {
      description: 'Pedidos e contagens das abas',
      ...json(
        z.object({
          data: z.array(orderListItemSchema),
          meta: z.object({
            page: z.number().int(),
            pageSize: z.number().int(),
            total: z.number().int(),
            totalPages: z.number().int(),
            counts: countsSchema,
          }),
        }),
      ),
    },
    400: { description: 'VALIDATION_ERROR: status, page ou pageSize inválido' },
    401: { description: 'UNAUTHORIZED' },
    403: { description: 'FORBIDDEN: só Cliente e Vendedor' },
  },
};
