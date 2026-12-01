import { runInTransaction } from '@/lib/transaction';
import type { DomainModule } from '@/shared/types/domain-module';

import { CollectionAlbumResetController } from './collection-album-reset.controller';
import { PrismaCollectionAlbumResetRepository } from './collection-album-reset.repository';
import { createCollectionAlbumResetRoutes } from './collection-album-reset.routes';
import { CollectionAlbumResetService } from './collection-album-reset.service';
import { registerCollectionAlbumResetDocs } from './collection-album-reset.swagger';

const collectionAlbumResetService = new CollectionAlbumResetService({
  albums: new PrismaCollectionAlbumResetRepository(),
  runInTransaction,
});

export const collectionAlbumResetModule: DomainModule = {
  basePath: '/collections/me/albums',
  router: createCollectionAlbumResetRoutes(
    new CollectionAlbumResetController(collectionAlbumResetService),
  ),
  registerDocs: registerCollectionAlbumResetDocs,
};
