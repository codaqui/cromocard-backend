import { prisma } from '@/lib/prisma';
import type { DomainModule } from '@/shared/types/domain-module';

import { PrismaCollectionAlbumsRepository } from './collection-albums.repository';
import { CollectionAlbumsService } from './collection-albums.service';
import { PrismaCollectionCardsRepository } from './collection-cards.repository';
import { PrismaCollectionCategoriesRepository } from './collection-categories.repository';
import { PrismaCollectionPrices } from './collection-prices.repository';
import { PrismaCollectionPrivacyRepository } from './collection-privacy.repository';
import { CollectionPrivacyService } from './collection-privacy.service';
import { CollectionSharingController } from './collection-sharing.controller';
import { PrismaCollectionSharingRepository } from './collection-sharing.repository';
import { CollectionSharingService } from './collection-sharing.service';
import { CollectionController } from './collection.controller';
import { PrismaCollectionRepository } from './collection.repository';
import { createCollectionRoutes } from './collection.routes';
import { CollectionService } from './collection.service';
import { registerCollectionDocs } from './collection.swagger';
import { SharedCollectionService } from './shared-collection.service';

const collections = new PrismaCollectionRepository(prisma);
const cards = new PrismaCollectionCardsRepository(prisma);
const albums = new PrismaCollectionAlbumsRepository(prisma);
const sharing = new PrismaCollectionSharingRepository(prisma);
const prices = new PrismaCollectionPrices(prisma);
const now = () => new Date();

const collectionService = new CollectionService({
  collections,
  cards,
  categories: new PrismaCollectionCategoriesRepository(prisma),
  prices,
  now,
});

const collectionAlbumsService = new CollectionAlbumsService({ collections, albums, prices, now });

const sharingController = new CollectionSharingController(
  new CollectionSharingService({ collections, sharing }),
  new SharedCollectionService({ sharing, collections, albums, cards, now }),
);

const collectionPrivacyService = new CollectionPrivacyService(
  new PrismaCollectionPrivacyRepository(prisma),
);

export { collectionPrivacyService, collectionService };

export const collectionModule: DomainModule = {
  basePath: '/collections',
  router: createCollectionRoutes(
    new CollectionController(collectionService, collectionAlbumsService, collectionPrivacyService),
    sharingController,
  ),
  registerDocs: registerCollectionDocs,
};
