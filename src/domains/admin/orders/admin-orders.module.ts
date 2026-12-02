import { env } from '@/config/env';
import { logger } from '@/config/logger';
import { auditLogService } from '@/domains/admin/audit-logs/audit-logs.module';
import { listingPurchaseService } from '@/domains/marketplace/listings/listing-detail.module';
import { paymentReleaseService } from '@/domains/marketplace/orders/orders.module';
import { prisma } from '@/lib/prisma';
import { runInTransaction } from '@/lib/transaction';
import { mailProvider } from '@/providers/mail/mail.factory';
import { paymentProvider } from '@/providers/payment/payment-provider.instance';
import { createShippingProvider } from '@/providers/shipping/shipping.factory';
import type { DomainModule } from '@/shared/types/domain-module';

import { AdminOrderCancellationService } from './admin-order-cancellation.service';
import { AdminOrderReleaseService } from './admin-order-release.service';
import { AdminOrdersController } from './admin-orders.controller';
import { PrismaAdminOrdersRepository } from './admin-orders.repository';
import { ADMIN_ORDERS_BASE_PATH, createAdminOrdersRoutes } from './admin-orders.routes';
import { AdminOrdersService } from './admin-orders.service';
import { registerAdminOrdersDocs } from './admin-orders.swagger';

const repository = new PrismaAdminOrdersRepository(prisma);
const now = () => new Date();

const adminOrdersService = new AdminOrdersService({
  repository,
  releaseDays: env.PAYMENT_RELEASE_DAYS,
  now,
});

const cancellation = new AdminOrderCancellationService({
  repository,
  payments: paymentProvider,
  shipping: createShippingProvider(),
  listings: listingPurchaseService,
  audit: auditLogService,
  mail: mailProvider,
  transaction: runInTransaction,
  details: adminOrdersService,
  links: {
    buyerOrderUrl: (orderId) => `${env.FRONTEND_URL}/pedidos/${orderId}`,
    sellerOrdersUrl: `${env.FRONTEND_URL}/vendedor/pedidos`,
  },
  logger,
  now,
});

const release = new AdminOrderReleaseService({
  statuses: repository,
  releases: paymentReleaseService,
  audit: auditLogService,
  details: adminOrdersService,
});

export const adminOrdersModule: DomainModule = {
  basePath: ADMIN_ORDERS_BASE_PATH,
  router: createAdminOrdersRoutes(
    new AdminOrdersController({ orders: adminOrdersService, cancellation, release }),
  ),
  registerDocs: registerAdminOrdersDocs,
};
