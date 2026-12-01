import { prisma } from '@/lib/prisma';
import type { DomainModule } from '@/shared/types/domain-module';

import { PrismaCollectionAlbumDetailRepository } from './collection-album-detail.repository';
import { CollectionAlbumShareController } from './collection-album-share.controller';
import { PrismaCollectionAlbumShareRepository } from './collection-album-share.repository';
import {
  createCollectionAlbumShareRoutes,
  createSharedAlbumRoutes,
} from './collection-album-share.routes';
import { CollectionAlbumShareService } from './collection-album-share.service';
import {
  registerCollectionAlbumShareDocs,
  registerSharedAlbumDocs,
} from './collection-album-share.swagger';
import { PrismaCollectionPrices } from './collection-prices.repository';

const controller = new CollectionAlbumShareController(
  new CollectionAlbumShareService({
    shares: new PrismaCollectionAlbumShareRepository(prisma),
    albums: new PrismaCollectionAlbumDetailRepository(prisma),
    prices: new PrismaCollectionPrices(prisma),
    now: () => new Date(),
  }),
);

export const collectionAlbumShareModule: DomainModule = {
  basePath: '/collections/me/albums',
  router: createCollectionAlbumShareRoutes(controller),
  registerDocs: registerCollectionAlbumShareDocs,
};

/** Registrado antes do `collectionModule`, que autentica tudo o que passa por `/collections`. */
export const sharedAlbumsModule: DomainModule = {
  basePath: '/collections/shared',
  router: createSharedAlbumRoutes(controller),
  registerDocs: registerSharedAlbumDocs,
};
