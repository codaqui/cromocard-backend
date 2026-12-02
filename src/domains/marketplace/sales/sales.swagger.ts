import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { z } from '@/lib/zod';

import { listSalesQuerySchema, purchaseLabelSchema, SALES_TABS } from './sales.validator';

const tags = ['Marketplace - Pedidos e envios'];
const security = [{ bearerAuth: [] }];
const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
const data = (schema: z.ZodType) => json(z.object({ data: schema }));
const money = (example: string) => z.string().openapi({ example });
const idParams = z.object({ id: z.uuid() });
const STATUSES = ['PAID', 'SHIPPED', 'DELIVERED', 'COMPLETED', 'CANCELED'] as const;
const common = {
  401: { description: 'UNAUTHORIZED' },
  403: { description: 'FORBIDDEN: só Vendedor' },
};
const notFound = {
  404: { description: 'ORDER_NOT_FOUND: pedido de outro vendedor ou inexistente' },
};
const providerDown = {
  502: { description: 'SHIPPING_PROVIDER_ERROR: o Melhor Envio não respondeu' },
};

const saleListItemSchema = z.object({
  id: z.uuid(),
  code: z.number().int().openapi({ example: 42, description: 'Exibido como #PED-00042 (ADR-076)' }),
  status: z.enum(STATUSES),
  createdAt: z.iso.datetime(),
  itemsAmount: money('1750.00'),
  shipBy: z.iso.datetime().nullable().openapi({ description: 'Pagamento + 48 h (CCD109, R3)' }),
  trackingCode: z.string().nullable(),
  trackingUrl: z.string().nullable(),
  card: z.object({
    name: z.string(),
    number: z.string().nullable(),
    frontImageUrl: z.string().nullable(),
    conditionName: z.string().nullable(),
  }),
  buyer: z.object({
    displayName: z.string().openapi({ example: 'Ana Beatriz L.' }),
    city: z.string(),
    state: z.string(),
  }),
});

const summarySchema = z.object({
  awaitingShipment: z.number().int(),
  inTransit: z.number().int(),
  inTransitCarriers: z.array(z.string()).openapi({ example: ['Correios', 'Jadlog'] }),
  deliveredThisMonth: z.number().int(),
  deliveredThisWeek: z.number().int(),
  retainedAmount: money('4280.00'),
});

const saleDetailSchema = saleListItemSchema.extend({
  shippingMethod: z.string().openapi({ example: 'Correios SEDEX' }),
  shippingAmount: money('38.40'),
  shippingAddress: z.object({
    recipientName: z.string(),
    street: z.string(),
    number: z.string(),
    complement: z.string().nullable(),
    neighborhood: z.string(),
    city: z.string(),
    state: z.string(),
    zipCode: z.string(),
  }),
  package: z.object({
    lengthCm: z.number(),
    widthCm: z.number(),
    heightCm: z.number(),
    weightKg: z.number(),
    declaredValue: money('1750.00'),
  }),
  sender: z
    .object({ street: z.string(), number: z.string(), city: z.string(), state: z.string() })
    .nullable(),
  senderMissing: z.array(z.enum(['cpf', 'phone', 'address'])),
  requiresAgency: z.boolean().openapi({ description: 'Frete da Jadlog: a compra exige a agência' }),
  platformFee: money('87.50'),
  netAmount: money('1662.50'),
  releaseDays: z.number().int().openapi({ description: 'PAYMENT_RELEASE_DAYS' }),
});

const salesListPath: RouteConfig = {
  method: 'get',
  path: '/sales',
  tags,
  security,
  summary: 'Pedidos e envios: vendas do vendedor por aba e período, com os cartões (CCD109)',
  request: { query: listSalesQuerySchema },
  responses: {
    200: {
      description: `Vendas da aba (${SALES_TABS.join(', ')}), 20 por página, e os cartões`,
      ...json(
        z.object({
          data: z.array(saleListItemSchema),
          meta: z.object({
            page: z.number().int(),
            pageSize: z.number().int(),
            total: z.number().int(),
            totalPages: z.number().int(),
            counts: z.object(Object.fromEntries(SALES_TABS.map((tab) => [tab, z.number().int()]))),
            summary: summarySchema,
          }),
        }),
      ),
    },
    400: { description: 'VALIDATION_ERROR: aba, período ou página inválidos' },
    ...common,
  },
};

const saleDetailPath: RouteConfig = {
  method: 'get',
  path: '/sales/{id}',
  tags,
  security,
  summary: 'Detalhe da venda para o modal Gerar etiqueta (CCD109)',
  request: { params: idParams },
  responses: { 200: { description: 'Venda', ...data(saleDetailSchema) }, ...common, ...notFound },
};

const saleAgenciesPath: RouteConfig = {
  method: 'get',
  path: '/sales/{id}/agencies',
  tags,
  security,
  summary: 'Agências da Jadlog na cidade do endereço principal do vendedor (CCD109, R19)',
  request: { params: idParams },
  responses: {
    200: {
      description: 'Agências; vazio fora da Jadlog ou sem agência na cidade',
      ...data(z.array(z.object({ id: z.string(), name: z.string(), address: z.string() }))),
    },
    422: { description: 'SENDER_DATA_REQUIRED: vendedor sem endereço principal' },
    ...common,
    ...notFound,
    ...providerDown,
  },
};

const purchaseLabelPath: RouteConfig = {
  method: 'post',
  path: '/sales/{id}/shipping-label',
  tags,
  security,
  summary: 'Compra a etiqueta no Melhor Envio e deixa o pedido Enviado (CCD109, ADR-080)',
  request: { params: idParams, body: json(purchaseLabelSchema) },
  responses: {
    200: {
      description: 'Etiqueta gerada; o comprador recebe o e-mail depois do commit',
      ...data(
        z.object({
          trackingCode: z.string(),
          trackingUrl: z.string(),
          shippingMethod: z.string(),
          shippedAt: z.iso.datetime(),
          postBy: z.iso.datetime().nullable(),
        }),
      ),
    },
    400: { description: 'VALIDATION_ERROR: agencyId obrigatório no frete da Jadlog' },
    422: {
      description:
        'INVALID_ORDER_STATUS (pedido não está Pago ou já tem etiqueta), SENDER_DATA_REQUIRED (details: campos que faltam) ou SHIPPING_LABEL_REJECTED (details: motivo do Melhor Envio)',
    },
    ...common,
    ...notFound,
    ...providerDown,
  },
};

const printLabelPath: RouteConfig = {
  method: 'get',
  path: '/sales/{id}/shipping-label',
  tags,
  security,
  summary: 'Link da etiqueta para impressão, pedido ao Melhor Envio na hora (CCD109, R8)',
  request: { params: idParams },
  responses: {
    200: { description: 'Link temporário', ...data(z.object({ url: z.string() })) },
    ...common,
    404: { description: 'ORDER_NOT_FOUND: pedido de outro vendedor ou sem etiqueta' },
    ...providerDown,
  },
};

const salesPaths = [
  salesListPath,
  saleDetailPath,
  saleAgenciesPath,
  purchaseLabelPath,
  printLabelPath,
];

export function registerSalesDocs(registry: OpenAPIRegistry): void {
  salesPaths.forEach((path) => registry.registerPath(path));
}

export function registerShippingWebhookDocs(registry: OpenAPIRegistry): void {
  registry.registerPath({
    method: 'post',
    path: '/shipping/webhook',
    tags: ['Marketplace - Webhook de frete'],
    summary:
      'Eventos do Melhor Envio, com a assinatura X-ME-Signature (ADR-067): order.posted grava a postagem (CCD109) e order.delivered marca o pedido como entregue (CCD110)',
    description:
      'order.delivered (data.id = etiqueta, data.delivered_at no horário de Brasília) passa o pedido de SHIPPED a DELIVERED e, depois do commit, manda o e-mail ao comprador. order.undelivered, order.cancelled e outros eventos são ignorados, só com o tipo e a etiqueta no log (ADR-081, item 2). Responde depois de gravar.',
    request: { headers: z.object({ 'x-me-signature': z.string() }) },
    responses: {
      200: {
        description: 'Evento gravado; repetido, ignorado ou de etiqueta desconhecida, nada muda',
        ...json(z.object({ received: z.literal(true) })),
      },
      400: { description: 'INVALID_SIGNATURE: assinatura ausente ou inválida; nada muda' },
    },
  });
}
