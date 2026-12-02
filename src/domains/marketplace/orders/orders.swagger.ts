import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { z } from '@/lib/zod';

import { buyerOrdersListPath, orderDetailSchema } from './buyer-orders.swagger';
import { createOrderSchema, orderIdParamSchema, reportProblemSchema } from './orders.validator';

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
  buyerOrdersListPath,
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
      409: { description: 'CPF_TAKEN' },
      422: {
        description:
          'LISTING_UNAVAILABLE, OWN_LISTING, NO_SHIPPING_AVAILABLE ou SELLER_WITHOUT_ADDRESS',
      },
      502: { description: 'SHIPPING_PROVIDER_ERROR ou PAYMENT_PROVIDER_ERROR' },
    },
  },
  {
    method: 'get',
    path: '/orders/{id}',
    tags,
    security,
    summary: 'Detalhe do pedido para o comprador (CCD072 e CCD077)',
    request: { params: orderIdParamSchema },
    responses: {
      200: { description: 'Pedido', ...json(z.object({ data: orderDetailSchema })) },
      400: { description: 'VALIDATION_ERROR: id inválido' },
      401: { description: 'UNAUTHORIZED' },
      404: { description: 'ORDER_NOT_FOUND: inexistente ou de outra pessoa' },
    },
  },
  {
    method: 'post',
    path: '/orders/{id}/cancel-checkout',
    tags,
    security,
    summary: 'Volta da Stripe sem pagar: expira a sessão e cancela o pedido na hora (CCD072, L4)',
    request: { params: orderIdParamSchema },
    responses: {
      200: {
        description: 'Pedido como ficou; o já pago ou cancelado volta sem mudança',
        ...json(z.object({ data: orderResultSchema })),
      },
      401: { description: 'UNAUTHORIZED' },
      404: { description: 'ORDER_NOT_FOUND' },
    },
  },
  {
    method: 'post',
    path: '/orders/{id}/confirm-receipt',
    tags,
    security,
    summary:
      'Confirma o recebimento: transfere ao vendedor a carta menos 5% e conclui o pedido (CCD110)',
    request: { params: orderIdParamSchema },
    responses: {
      200: {
        description: 'Pedido concluído, igual ao GET /orders/{id}',
        ...json(z.object({ data: orderDetailSchema })),
      },
      400: { description: 'VALIDATION_ERROR: id inválido' },
      401: { description: 'UNAUTHORIZED' },
      404: { description: 'ORDER_NOT_FOUND: inexistente ou de outra pessoa' },
      422: {
        description:
          'INVALID_ORDER_STATUS (fora de DELIVERED ou já transferido), STRIPE_ACCOUNT_NOT_READY ou PAYMENT_CHARGE_MISSING (o pedido fica com release_failed_at)',
      },
      502: {
        description:
          'PAYMENT_PROVIDER_ERROR: a Stripe recusou ou não respondeu; o pedido continua DELIVERED, com release_failed_at',
      },
    },
  },
  {
    method: 'post',
    path: '/orders/{id}/problem',
    tags,
    security,
    summary:
      'Relata um problema na entrega: suspende a liberação automática até o suporte analisar (CCD110)',
    request: { params: orderIdParamSchema, body: json(reportProblemSchema) },
    responses: {
      200: {
        description: 'Pedido com problemReportedAt, igual ao GET /orders/{id}',
        ...json(z.object({ data: orderDetailSchema })),
      },
      400: {
        description:
          'VALIDATION_ERROR: description ausente, vazia, só com espaços ou com mais de 500 caracteres',
      },
      401: { description: 'UNAUTHORIZED' },
      404: { description: 'ORDER_NOT_FOUND: inexistente ou de outra pessoa' },
      422: {
        description:
          'PROBLEM_ALREADY_REPORTED, ou INVALID_ORDER_STATUS (fora de SHIPPED e DELIVERED, ou já transferido)',
      },
    },
  },
];

export function registerOrdersDocs(registry: OpenAPIRegistry): void {
  ordersPaths.forEach((path) => registry.registerPath(path));
}
