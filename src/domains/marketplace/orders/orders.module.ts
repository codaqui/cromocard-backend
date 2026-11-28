import { listingPurchaseService } from '@/domains/marketplace/listings/listing-detail.module';
import { addressesService } from '@/domains/users/addresses/addresses.module';
import { env } from '@/config/env';
import { prisma } from '@/lib/prisma';
import { runInTransaction } from '@/lib/transaction';
import { paymentProvider } from '@/providers/payment/payment-provider.instance';
import { createShippingProvider } from '@/providers/shipping/shipping.factory';
import type { DomainModule } from '@/shared/types/domain-module';

import { BuyerGuard } from './buyer-guard';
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
});

export const ordersModule: DomainModule = {
  basePath: '/orders',
  router: createOrdersRoutes(new OrdersController(ordersService)),
  registerDocs: registerOrdersDocs,
};
