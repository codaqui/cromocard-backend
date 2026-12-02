import { Router } from 'express';

import { authenticate } from '@/shared/middlewares/authenticate';
import { authorize } from '@/shared/middlewares/authorize';

import type { CollectionAlbumDetailController } from './collection-album-detail.controller';

export function createCollectionAlbumDetailRoutes(
  controller: CollectionAlbumDetailController,
): Router {
  const router = Router();

  router.use(authenticate, authorize('CUSTOMER', 'SELLER'));
  router.get('/:albumId', controller.getAlbum);
  router.get('/:albumId/cards', controller.listCards);

  return router;
}
