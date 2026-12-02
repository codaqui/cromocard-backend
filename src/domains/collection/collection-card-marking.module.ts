import { runInTransaction } from '@/lib/transaction';
import type { DomainModule } from '@/shared/types/domain-module';

import { CollectionCardMarkingController } from './collection-card-marking.controller';
import { PrismaCollectionCardMarkingRepository } from './collection-card-marking.repository';
import { createCollectionCardMarkingRoutes } from './collection-card-marking.routes';
import { CollectionCardMarkingService } from './collection-card-marking.service';
import { registerCollectionCardMarkingDocs } from './collection-card-marking.swagger';

const collectionCardMarkingService = new CollectionCardMarkingService({
  markings: new PrismaCollectionCardMarkingRepository(),
  runInTransaction,
});

export const collectionCardMarkingModule: DomainModule = {
  basePath: '/collections/me/cards',
  router: createCollectionCardMarkingRoutes(
    new CollectionCardMarkingController(collectionCardMarkingService),
  ),
  registerDocs: registerCollectionCardMarkingDocs,
};
