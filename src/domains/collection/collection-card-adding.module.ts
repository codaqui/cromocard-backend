import { prisma } from '@/lib/prisma';
import { runInTransaction } from '@/lib/transaction';
import type { DomainModule } from '@/shared/types/domain-module';

import { PrismaCollectionRepository } from './collection.repository';
import { CollectionCardAddingController } from './collection-card-adding.controller';
import { PrismaCollectionCardAddingRepository } from './collection-card-adding.repository';
import { createCollectionCardAddingRoutes } from './collection-card-adding.routes';
import { CollectionCardAddingService } from './collection-card-adding.service';
import { registerCollectionCardAddingDocs } from './collection-card-adding.swagger';

export const collectionCardsService = new CollectionCardAddingService({
  collections: new PrismaCollectionRepository(prisma),
  cards: new PrismaCollectionCardAddingRepository(prisma),
  runInTransaction,
});

export const collectionCardAddingModule: DomainModule = {
  basePath: '/collections/me/cards',
  router: createCollectionCardAddingRoutes(
    new CollectionCardAddingController(collectionCardsService),
  ),
  registerDocs: registerCollectionCardAddingDocs,
};
