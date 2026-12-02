import { connectedAccountsService } from '@/domains/marketplace/payments/payments.module';
import { usersService } from '@/domains/users/users.module';
import { prisma } from '@/lib/prisma';
import { runInTransaction } from '@/lib/transaction';
import { createStorageProvider } from '@/providers/storage/storage.factory';
import type { DomainModule } from '@/shared/types/domain-module';

import { createOwnListingPhotoPolicy } from './listing-photos';
import { SellerListingActionsController } from './seller-listing-actions.controller';
import { PrismaSellerListingActionsRepository } from './seller-listing-actions.repository';
import { SellerListingActionsService } from './seller-listing-actions.service';
import { registerSellerListingActionsDocs } from './seller-listing-actions.swagger';
import { SellerListingsController } from './seller-listings.controller';
import { PrismaSellerListingsRepository } from './seller-listings.repository';
import { createSellerListingsRoutes } from './seller-listings.routes';
import { SellerListingsService } from './seller-listings.service';
import { registerSellerListingsDocs } from './seller-listings.swagger';

const storage = createStorageProvider();

const sellerListingsRepository = new PrismaSellerListingsRepository(prisma);
const isOwnListingPhoto = createOwnListingPhotoPolicy((key) => storage.getUrl(key));

const sellerListingsService = new SellerListingsService({
  repository: sellerListingsRepository,
  sellerAccounts: connectedAccountsService,
  sellerAddresses: usersService,
  isOwnListingPhoto,
  runInTransaction,
});

const sellerListingActionsService = new SellerListingActionsService({
  repository: new PrismaSellerListingActionsRepository(prisma),
  conditions: sellerListingsRepository,
  sellerAccounts: connectedAccountsService,
  isOwnListingPhoto,
  runInTransaction,
});

export const sellerListingsModule: DomainModule = {
  basePath: '/me/listings',
  router: createSellerListingsRoutes(
    new SellerListingsController(sellerListingsService),
    new SellerListingActionsController(sellerListingActionsService),
  ),
  registerDocs: (registry) => {
    registerSellerListingsDocs(registry);
    registerSellerListingActionsDocs(registry);
  },
};
