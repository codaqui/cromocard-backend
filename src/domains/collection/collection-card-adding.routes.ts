import { Router } from 'express';

import { authenticate } from '@/shared/middlewares/authenticate';
import { authorize } from '@/shared/middlewares/authorize';

import type { CollectionCardAddingController } from './collection-card-adding.controller';

export function createCollectionCardAddingRoutes(
  controller: CollectionCardAddingController,
): Router {
  const router = Router();
  router.use(authenticate, authorize('CUSTOMER', 'SELLER'));
  router.post('/', controller.add);
  router.get('/:cardId', controller.holding);
  return router;
}
