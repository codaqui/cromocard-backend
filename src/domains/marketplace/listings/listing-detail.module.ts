import { prisma } from '@/lib/prisma';
import type { DomainModule } from '@/shared/types/domain-module';

import { ListingDetailController } from './listing-detail.controller';
import { PrismaListingDetailRepository } from './listing-detail.repository';
import { PrismaListingPurchaseRepository } from './listing-purchase.repository';
import { ListingPurchaseService } from './listing-purchase.service';
import { createListingDetailRoutes } from './listing-detail.routes';
import { ListingDetailService } from './listing-detail.service';
import { registerListingDetailDocs } from './listing-detail.swagger';

const listingDetailRepository = new PrismaListingDetailRepository(prisma);

export const listingPurchaseService = new ListingPurchaseService(
  new PrismaListingPurchaseRepository(prisma),
);

export const listingDetailModule: DomainModule = {
  basePath: '/listings',
  router: createListingDetailRoutes(
    new ListingDetailController(new ListingDetailService(listingDetailRepository)),
  ),
  registerDocs: registerListingDetailDocs,
};
