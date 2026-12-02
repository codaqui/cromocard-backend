import { Router } from 'express';

import { authenticate } from '@/shared/middlewares/authenticate';
import { authorize } from '@/shared/middlewares/authorize';

import type { CollectionAlbumShareController } from './collection-album-share.controller';

export function createCollectionAlbumShareRoutes(
  controller: CollectionAlbumShareController,
): Router {
  const router = Router();

  router.use(authenticate, authorize('CUSTOMER', 'SELLER'));
  router.get('/:albumId/share', controller.getShare);
  router.patch('/:albumId/share', controller.updateShare);

  return router;
}

/** A página do link do álbum abre sem login (R9). */
export function createSharedAlbumRoutes(controller: CollectionAlbumShareController): Router {
  const router = Router();

  router.get('/:username/albums/:albumId', controller.getSharedAlbum);

  return router;
}
