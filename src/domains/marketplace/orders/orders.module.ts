import { listingPurchaseService } from '@/domains/marketplace/listings/listing-detail.module';
import { addressesService } from '@/domains/users/addresses/addresses.module';
import { env } from '@/config/env';
import { logger } from '@/config/logger';
import { prisma } from '@/lib/prisma';
import { runInTransaction } from '@/lib/transaction';
import { mailProvider } from '@/providers/mail/mail.factory';
import { paymentProvider } from '@/providers/payment/payment-provider.instance';
import { createShippingProvider } from '@/providers/shipping/shipping.factory';
import type { DomainModule } from '@/shared/types/domain-module';

import { BuyerGuard } from './buyer-guard';
import { BuyerOrderActionsService } from './buyer-order-actions.service';
import { PrismaBuyerOrdersRepository } from './buyer-orders.repository';
import { BuyerOrdersService } from './buyer-orders.service';
import { CancelCheckoutService } from './cancel-checkout.service';
import { PrismaBuyersRepository } from './buyers.repository';
import { CheckoutController } from './checkout.controller';
import { createCheckoutRoutes } from './checkout.routes';
import { CheckoutService } from './checkout.service';
import { registerCheckoutDocs } from './checkout.swagger';
import { OrdersController } from './orders.controller';
import { PrismaOrdersRepository } from './orders.repository';
import { createOrdersRoutes } from './orders.routes';
import { OrdersService, type PaymentReturn } from './orders.service';
import { registerOrdersDocs } from './orders.swagger';
import { ShippingQuoter } from './shipping-quoter';
import { localPaymentFor } from './local-payment-simulator';
import { PrismaOrderPaymentsRepository } from './order-payments.repository';
import { OrderPaymentsService } from './order-payments.service';
import { PrismaPaymentReleaseRepository } from './payment-release.repository';
import { PaymentReleaseService } from './payment-release.service';

const buyersRepository = new PrismaBuyersRepository(prisma);
const quoter = new ShippingQuoter(createShippingProvider());

const buyers = new BuyerGuard(buyersRepository);

const checkoutService = new CheckoutService({
  buyers,
  listings: listingPurchaseService,
  addresses: addressesService,
  quoter,
});

export const checkoutModule: DomainModule = {
  basePath: '/listings',
  router: createCheckoutRoutes(new CheckoutController(checkoutService)),
  registerDocs: registerCheckoutDocs,
};

const resultUrl = (orderId: string, outcome: PaymentReturn) =>
  `${env.FRONTEND_URL}/pedidos/${orderId}/pagamento?retorno=${outcome}`;

const orderPaymentsRepository = new PrismaOrderPaymentsRepository(prisma);

export const orderPaymentsService = new OrderPaymentsService({
  repository: orderPaymentsRepository,
  listings: listingPurchaseService,
  transaction: runInTransaction,
  mail: mailProvider,
  orderUrl: () => `${env.FRONTEND_URL}/vendedor/pedidos`,
  logger,
});

export const ordersService = new OrdersService({
  buyers,
  buyersRepository,
  listings: listingPurchaseService,
  addresses: addressesService,
  quoter,
  repository: new PrismaOrdersRepository(prisma),
  payments: paymentProvider,
  transaction: runInTransaction,
  resultUrl,
  onSessionOpened: localPaymentFor(env, orderPaymentsService, logger),
});

const cancelCheckoutService = new CancelCheckoutService({
  orders: ordersService,
  sessions: orderPaymentsRepository,
  payments: paymentProvider,
  cancelUnpaid: orderPaymentsService.cancelUnpaid,
  transaction: runInTransaction,
  logger,
});

const buyerOrdersRepository = new PrismaBuyerOrdersRepository(prisma);
const now = () => new Date();

const buyerOrdersService = new BuyerOrdersService({
  repository: buyerOrdersRepository,
  releaseDays: env.PAYMENT_RELEASE_DAYS,
});

export const paymentReleaseService = new PaymentReleaseService({
  repository: new PrismaPaymentReleaseRepository(prisma),
  payments: paymentProvider,
  transaction: runInTransaction,
  mail: mailProvider,
  sellerOrdersUrl: `${env.FRONTEND_URL}/vendedor/pedidos`,
  releaseDays: env.PAYMENT_RELEASE_DAYS,
  logger,
  now,
});

const buyerOrderActionsService = new BuyerOrderActionsService({
  orders: buyerOrdersService,
  repository: buyerOrdersRepository,
  releases: paymentReleaseService,
  now,
});

export const ordersModule: DomainModule = {
  basePath: '/orders',
  router: createOrdersRoutes(
    new OrdersController({
      orders: ordersService,
      cancellation: cancelCheckoutService,
      buyerOrders: buyerOrdersService,
      actions: buyerOrderActionsService,
    }),
  ),
  registerDocs: registerOrdersDocs,
};
