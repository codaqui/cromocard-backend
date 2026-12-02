import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { z } from '@/lib/zod';

import {
  ADMIN_ORDER_TABS,
  cancelAdminOrderSchema,
  listAdminOrdersQuerySchema,
} from './admin-orders.validator';

const tags = ['Administração - Pedidos e pagamentos'];
const security = [{ bearerAuth: [] }];
const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
const data = (schema: z.ZodType) => json(z.object({ data: schema }));
const money = (example: string) => z.string().openapi({ example });
const idParams = z.object({ id: z.uuid() });
const STATUSES = [
  'AWAITING_PAYMENT',
  'PAID',
  'SHIPPED',
  'DELIVERED',
  'COMPLETED',
  'CANCELED',
] as const;

const access = {
  401: { description: 'UNAUTHORIZED: sem token' },
  403: { description: 'FORBIDDEN: só administradores (CUSTOMER e SELLER recebem 403)' },
};
const notFound = { 404: { description: 'ORDER_NOT_FOUND: pedido inexistente ou excluído' } };
const invalidId = { 400: { description: 'VALIDATION_ERROR: id fora do formato UUID' } };

const totals = z.object({ amount: money('18420.00'), orders: z.number().int() });

const summarySchema = z.object({
  custody: totals.openapi({
    description: 'Pagos, enviados e entregues ainda não liberados: carta e frete (R3)',
  }),
  toReleaseIn7Days: totals.openapi({
    description:
      'Entregues sem problema relatado com a liberação até 7 dias à frente: carta menos 5%',
  }),
  releasedThisMonth: totals.openapi({
    description: 'Concluídos pelo released_at no mês corrente (Brasília): carta menos a taxa',
  }),
  pendingTransfers: z.object({ orders: z.number().int() }).openapi({
    description: 'Entregues com release_failed_at e sem problema relatado',
  }),
});

const statusDetailSchema = z
  .union([
    z.object({
      kind: z.enum(['RESERVED_UNTIL', 'SHIP_BY', 'RELEASES_ON', 'RELEASED_ON']),
      at: z.iso.datetime(),
    }),
    z.object({ kind: z.literal('NO_LABEL_FOR'), days: z.number().int() }),
    z.object({ kind: z.literal('SHIPPED_VIA'), service: z.string() }),
    z.object({ kind: z.enum(['TRANSFER_FAILED', 'REFUNDED']) }),
  ])
  .nullable()
  .openapi({ description: 'Linha de apoio do status (R16)' });

const person = z.object({ id: z.uuid(), name: z.string(), username: z.string().nullable() });

const listItemSchema = z.object({
  id: z.uuid(),
  code: z.number().int().openapi({ example: 42, description: 'Exibido como #PED-00042 (ADR-076)' }),
  createdAt: z.iso.datetime(),
  status: z.enum(STATUSES),
  card: z.object({ name: z.string(), frontImageUrl: z.string().nullable() }),
  buyer: person,
  seller: person,
  totalAmount: money('1788.40'),
  late: z
    .boolean()
    .openapi({ description: 'Selo "Atrasado": pago há mais de 2 dias sem etiqueta' }),
  releasePending: z
    .boolean()
    .openapi({ description: 'Selo "Repasse pendente" (isReleasePending)' }),
  problemReported: z.boolean().openapi({ description: 'Selo "Problema relatado"' }),
  statusDetail: statusDetailSchema,
});

const detailSchema = listItemSchema.extend({
  card: z.object({
    name: z.string(),
    frontImageUrl: z.string().nullable(),
    category: z.string().nullable(),
    album: z.string().nullable(),
    condition: z.string(),
  }),
  seller: person.extend({ stripeAccountReady: z.boolean() }),
  timeline: z.object({
    paidAt: z.iso.datetime().nullable(),
    shippedAt: z.iso.datetime().nullable(),
    deliveredAt: z.iso.datetime().nullable(),
    releaseAt: z.iso.datetime().nullable(),
    releasedAt: z.iso.datetime().nullable(),
    canceledAt: z.iso.datetime().nullable(),
  }),
  releaseDays: z.number().int().openapi({ description: 'PAYMENT_RELEASE_DAYS (L21)' }),
  payment: z.object({
    itemsAmount: money('1750.00'),
    shippingAmount: money('38.40'),
    shippingMethod: z.string(),
    totalAmount: money('1788.40'),
    platformFee: money('87.50'),
    sellerNetAmount: money('1662.50'),
    chargeId: z.string().nullable().openapi({ example: 'ch_3Q…' }),
    transferId: z.string().nullable(),
  }),
  shipping: z.object({
    method: z.string(),
    trackingCode: z.string().nullable(),
    trackingUrl: z.string().nullable(),
  }),
  problem: z.object({ description: z.string(), reportedAt: z.iso.datetime() }).nullable(),
  cancelReason: z.string().nullable(),
  actions: z.object({ canCancel: z.boolean(), canRelease: z.boolean() }),
});

const countsSchema = z.object(
  Object.fromEntries(ADMIN_ORDER_TABS.map((tab) => [tab, z.number().int()])),
);

const summaryPath: RouteConfig = {
  method: 'get',
  path: '/admin/orders/summary',
  tags,
  security,
  summary: 'Os 4 totais de pedidos e pagamentos, sem os filtros da lista (CCD111, R3)',
  responses: { 200: { description: 'Totais', ...data(summarySchema) }, ...access },
};

const listPath: RouteConfig = {
  method: 'get',
  path: '/admin/orders',
  tags,
  security,
  summary: 'Pedidos por aba, período e busca, do mais recente ao mais antigo (CCD111)',
  request: { query: listAdminOrdersQuerySchema },
  responses: {
    200: {
      description: 'Pedidos da página e as quantidades de cada aba no período e na busca',
      ...json(
        z.object({
          data: z.array(listItemSchema),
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
    400: { description: 'VALIDATION_ERROR: aba, período, busca, página ou tamanho inválidos' },
    ...access,
  },
};

const detailPath: RouteConfig = {
  method: 'get',
  path: '/admin/orders/{id}',
  tags,
  security,
  summary: 'Detalhe do pedido para o painel lateral (CCD111)',
  request: { params: idParams },
  responses: {
    200: { description: 'Pedido', ...data(detailSchema) },
    ...invalidId,
    ...access,
    ...notFound,
  },
};

const cancelPath: RouteConfig = {
  method: 'post',
  path: '/admin/orders/{id}/cancel',
  tags,
  security,
  summary: 'Cancela e reembolsa o total do pedido (CCD111, R8–R10, R19, R20)',
  description:
    'Trava o pedido, cancela a etiqueta no Melhor Envio quando ele está Enviado, reembolsa o total pela Stripe (chave refund-<orderId>) e grava CANCELED, REFUNDED, o estoque e ORDER_REFUNDED; os e-mails saem depois do commit.',
  request: { params: idParams, body: json(cancelAdminOrderSchema) },
  responses: {
    200: { description: 'Pedido cancelado e reembolsado', ...data(detailSchema) },
    400: { description: 'VALIDATION_ERROR: id inválido ou motivo fora de 3 a 255 caracteres' },
    ...access,
    ...notFound,
    422: {
      description:
        'ORDER_ALREADY_CLOSED (concluído ou cancelado, inclusive a segunda chamada simultânea), INVALID_ORDER_STATUS (aguardando pagamento) ou PAYMENT_CHARGE_MISSING (sem charge_id)',
    },
    502: {
      description:
        'SHIPPING_PROVIDER_ERROR (o Melhor Envio não respondeu) ou PAYMENT_PROVIDER_ERROR (a Stripe recusou ou não respondeu); nada muda',
    },
  },
};

const releasePath: RouteConfig = {
  method: 'post',
  path: '/admin/orders/{id}/release',
  tags,
  security,
  summary: 'Libera agora o pagamento ao vendedor (CCD111, R11, R20–R22)',
  description:
    'Chama a liberação da CCD110 (carta menos 5%, transferência, COMPLETED, e-mail ao vendedor) e grava ORDER_PAYMENT_RELEASED na mesma transação.',
  request: { params: idParams },
  responses: {
    200: { description: 'Pagamento liberado', ...data(detailSchema) },
    ...invalidId,
    ...access,
    ...notFound,
    422: {
      description:
        'ORDER_ALREADY_CLOSED (concluído ou cancelado, inclusive o que fechou durante a espera da trava), INVALID_ORDER_STATUS (aguardando pagamento, pago ou enviado), STRIPE_ACCOUNT_NOT_READY ou PAYMENT_CHARGE_MISSING (estes dois gravam release_failed_at)',
    },
    502: {
      description:
        'PAYMENT_PROVIDER_ERROR: a Stripe recusou ou não respondeu; grava release_failed_at',
    },
  },
};

const adminOrdersPaths = [summaryPath, listPath, detailPath, cancelPath, releasePath];

export function registerAdminOrdersDocs(registry: OpenAPIRegistry): void {
  adminOrdersPaths.forEach((path) => registry.registerPath(path));
}
