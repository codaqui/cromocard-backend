import { Router } from 'express';

import { authenticate } from '@/shared/middlewares/authenticate';
import { authorize } from '@/shared/middlewares/authorize';

import type { CollectionSharingController } from './collection-sharing.controller';
import type { CollectionController } from './collection.controller';

export function createCollectionRoutes(
  controller: CollectionController,
  sharing: CollectionSharingController,
): Router {
  const router = Router();

  router.get('/shared/:username', sharing.getShared);
  router.get('/shared/:username/albums/:albumId/cards', sharing.listSharedAlbumCards);

  router.use(authenticate, authorize('CUSTOMER', 'SELLER'));
  router.get('/me/summary', controller.getSummary);
  router.get('/me/cards', controller.listCards);
  router.get('/me/albums', controller.listAlbums);
  router.get('/me/sharing', sharing.getSharing);
  router.patch('/me', sharing.update);
  router.post('/me/share-link', sharing.generateShareLink);
  router.delete('/me/albums/:albumId', controller.removeAlbum);
  router.get('/me/categories', controller.listAlbumCategories);
  router.get('/me/privacy', controller.getPrivacy);
  router.patch('/me/privacy', controller.updatePrivacy);

  return router;
}
