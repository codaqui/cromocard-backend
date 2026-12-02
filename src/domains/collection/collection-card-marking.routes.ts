import { Router } from 'express';

import { authenticate } from '@/shared/middlewares/authenticate';
import { authorize } from '@/shared/middlewares/authorize';

import type { CollectionCardMarkingController } from './collection-card-marking.controller';

export function createCollectionCardMarkingRoutes(
  controller: CollectionCardMarkingController,
): Router {
  const router = Router();

  router.use(authenticate, authorize('CUSTOMER', 'SELLER'));
  router.patch('/:cardId', controller.update);
  router.post('/:cardId/decrement', controller.decrement);
  router.post('/:cardId/remove', controller.remove);

  return router;
}
