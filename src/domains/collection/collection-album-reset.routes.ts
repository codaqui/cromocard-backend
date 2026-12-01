import { Router } from 'express';

import { authenticate } from '@/shared/middlewares/authenticate';
import { authorize } from '@/shared/middlewares/authorize';

import type { CollectionAlbumResetController } from './collection-album-reset.controller';

export function createCollectionAlbumResetRoutes(
  controller: CollectionAlbumResetController,
): Router {
  const router = Router();

  router.use(authenticate, authorize('CUSTOMER', 'SELLER'));
  router.post('/:albumId/reset', controller.reset);

  return router;
}
