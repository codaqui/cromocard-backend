import { categoryRootsService } from '@/domains/catalog/category-roots.module';
import { collectionCardsService } from '@/domains/collection/collection-card-adding.module';
import { listingsService } from '@/domains/marketplace/listings/listings.module';
import { prisma } from '@/lib/prisma';
import type { DomainModule } from '@/shared/types/domain-module';

import { CardsController } from './cards.controller';
import { PrismaCardsRepository } from './cards.repository';
import { createCardsRoutes } from './cards.routes';
import { CardsService } from './cards.service';
import { registerCardsDocs } from './cards.swagger';
import { PrismaCatalogSearchRepository } from './catalog-search.repository';
import { CatalogSearchService } from './catalog-search.service';

const service = new CardsService(new PrismaCardsRepository(prisma), {
  listings: listingsService,
  collection: collectionCardsService,
});

export const cardsModule: DomainModule = {
  basePath: '/cards',
  router: createCardsRoutes(new CardsController(service)),
  registerDocs: registerCardsDocs,
};

export const catalogSearchService = new CatalogSearchService(
  new PrismaCatalogSearchRepository(prisma),
  categoryRootsService,
);
