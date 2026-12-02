import { env } from '@/config/env';
import { logger } from '@/config/logger';
import { prisma } from '@/lib/prisma';
import { runInTransaction } from '@/lib/transaction';
import { mailProvider } from '@/providers/mail/mail.factory';
import { MELHOR_ENVIO_LABEL_MAX_MS } from '@/providers/shipping/melhor-envio.labels';
import { createShippingProvider } from '@/providers/shipping/shipping.factory';
import type { DomainModule } from '@/shared/types/domain-module';

import { localShipmentFor } from './local-posting-simulator';
import { SalesController } from './sales.controller';
import { PrismaSalesRepository } from './sales.repository';
import { createSalesRoutes, SALES_BASE_PATH } from './sales.routes';
import { SalesService } from './sales.service';
import { registerSalesDocs, registerShippingWebhookDocs } from './sales.swagger';
import { ShippingDeliveryService } from './shipping-delivery.service';
import { ShippingEventsService } from './shipping-events.service';
import { ShippingLabelService } from './shipping-label.service';
import { PrismaShippingLabelsRepository } from './shipping-labels.repository';
import { ShippingPostingService } from './shipping-posting.service';
import { ShippingWebhookController } from './shipping-webhook.controller';
import { createShippingWebhookRoutes, SHIPPING_BASE_PATH } from './shipping-webhook.routes';

const shippingProvider = createShippingProvider();
const labelsRepository = new PrismaShippingLabelsRepository(prisma);
const now = () => new Date();
const orderUrl = (orderId: string) => `${env.FRONTEND_URL}/pedidos/${orderId}`;
const LABEL_DATABASE_MARGIN_MS = 5_000;

const shippingEvents = new ShippingEventsService({
  provider: shippingProvider,
  logger,
  postings: new ShippingPostingService({ repository: labelsRepository, logger }),
  deliveries: new ShippingDeliveryService({
    repository: labelsRepository,
    transaction: runInTransaction,
    mail: mailProvider,
    orderUrl,
    releaseDays: env.PAYMENT_RELEASE_DAYS,
    logger,
  }),
});

const salesService = new SalesService({
  repository: new PrismaSalesRepository(prisma),
  releaseDays: env.PAYMENT_RELEASE_DAYS,
  now,
});

const labelService = new ShippingLabelService({
  repository: labelsRepository,
  provider: shippingProvider,
  transaction: runInTransaction,
  transactionTimeoutMs: MELHOR_ENVIO_LABEL_MAX_MS + LABEL_DATABASE_MARGIN_MS,
  mail: mailProvider,
  orderUrl,
  now,
  onLabelPurchased: localShipmentFor(env, shippingEvents, logger),
});

export const salesModule: DomainModule = {
  basePath: SALES_BASE_PATH,
  router: createSalesRoutes(new SalesController(salesService, labelService)),
  registerDocs: registerSalesDocs,
};

export const shippingWebhookModule: DomainModule = {
  basePath: SHIPPING_BASE_PATH,
  router: createShippingWebhookRoutes(new ShippingWebhookController(shippingEvents), {
    withFakeLabels: env.SHIPPING_DRIVER === 'fake',
  }),
  registerDocs: registerShippingWebhookDocs,
};
