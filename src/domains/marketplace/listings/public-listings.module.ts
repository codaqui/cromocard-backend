import { categoryRootsService } from '@/domains/catalog/category-roots.module';
import { prisma } from '@/lib/prisma';
import type { DomainModule } from '@/shared/types/domain-module';

import { listingsService } from './listings.module';
import { PublicListingsController } from './public-listings.controller';
import { PrismaPublicListingsRepository } from './public-listings.repository';
import { createPublicListingsRoutes } from './public-listings.routes';
import { PublicListingsService } from './public-listings.service';
import { registerPublicListingsDocs } from './public-listings.swagger';

export { publicListingWhere } from './public-listing-visibility';
export { locationOf, primaryAddressSelect, type SellerLocation } from './seller-location';

export const publicListingsService = new PublicListingsService({
  repository: new PrismaPublicListingsRepository(prisma),
  prices: listingsService,
  categoryRoots: categoryRootsService,
});

export const publicListingsModule: DomainModule = {
  basePath: '/listings',
  router: createPublicListingsRoutes(new PublicListingsController(publicListingsService)),
  registerDocs: registerPublicListingsDocs,
};
