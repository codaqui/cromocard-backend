import { listingPurchaseService } from '@/domains/marketplace/listings/listing-detail.module';
import { addressesService } from '@/domains/users/addresses/addresses.module';
import { prisma } from '@/lib/prisma';
import { createShippingProvider } from '@/providers/shipping/shipping.factory';
import type { DomainModule } from '@/shared/types/domain-module';

import { BuyerGuard } from './buyer-guard';
import { PrismaBuyersRepository } from './buyers.repository';
import { CheckoutController } from './checkout.controller';
import { createCheckoutRoutes } from './checkout.routes';
import { CheckoutService } from './checkout.service';
import { registerCheckoutDocs } from './checkout.swagger';
import { ShippingQuoter } from './shipping-quoter';

const buyersRepository = new PrismaBuyersRepository(prisma);
const quoter = new ShippingQuoter(createShippingProvider());

const checkoutService = new CheckoutService({
  buyers: new BuyerGuard(buyersRepository),
  listings: listingPurchaseService,
  addresses: addressesService,
  quoter,
});

export const checkoutModule: DomainModule = {
  basePath: '/listings',
  router: createCheckoutRoutes(new CheckoutController(checkoutService)),
  registerDocs: registerCheckoutDocs,
};
