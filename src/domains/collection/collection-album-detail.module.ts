import { prisma } from '@/lib/prisma';
import type { DomainModule } from '@/shared/types/domain-module';

import { CollectionAlbumDetailController } from './collection-album-detail.controller';
import { PrismaCollectionAlbumDetailRepository } from './collection-album-detail.repository';
import { createCollectionAlbumDetailRoutes } from './collection-album-detail.routes';
import { CollectionAlbumDetailService } from './collection-album-detail.service';
import { registerCollectionAlbumDetailDocs } from './collection-album-detail.swagger';
import { PrismaCollectionPrices } from './collection-prices.repository';

const collectionAlbumDetailService = new CollectionAlbumDetailService({
  albums: new PrismaCollectionAlbumDetailRepository(prisma),
  prices: new PrismaCollectionPrices(prisma),
  now: () => new Date(),
});

export const collectionAlbumDetailModule: DomainModule = {
  basePath: '/collections/me/albums',
  router: createCollectionAlbumDetailRoutes(
    new CollectionAlbumDetailController(collectionAlbumDetailService),
  ),
  registerDocs: registerCollectionAlbumDetailDocs,
};
