import { prisma } from '@/lib/prisma';
import type { DomainModule } from '@/shared/types/domain-module';

import { PrismaCollectionAlbumsRepository } from './collection-albums.repository';
import { CollectionAlbumsService } from './collection-albums.service';
import { PrismaCollectionCardsRepository } from './collection-cards.repository';
import { PrismaCollectionCategoriesRepository } from './collection-categories.repository';
import { PrismaCollectionPrices } from './collection-prices.repository';
import { CollectionController } from './collection.controller';
import { PrismaCollectionRepository } from './collection.repository';
import { createCollectionRoutes } from './collection.routes';
import { CollectionService } from './collection.service';
import { registerCollectionDocs } from './collection.swagger';

const collections = new PrismaCollectionRepository(prisma);
const prices = new PrismaCollectionPrices(prisma);
const now = () => new Date();

const collectionService = new CollectionService({
  collections,
  cards: new PrismaCollectionCardsRepository(prisma),
  categories: new PrismaCollectionCategoriesRepository(prisma),
  prices,
  now,
});

const collectionAlbumsService = new CollectionAlbumsService({
  collections,
  albums: new PrismaCollectionAlbumsRepository(prisma),
  prices,
  now,
});

export { collectionService };

export const collectionModule: DomainModule = {
  basePath: '/collections',
  router: createCollectionRoutes(
    new CollectionController(collectionService, collectionAlbumsService),
  ),
  registerDocs: registerCollectionDocs,
};
