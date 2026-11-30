import { Router } from 'express';

import { authenticate } from '@/shared/middlewares/authenticate';
import { authorize } from '@/shared/middlewares/authorize';

import type { FavoritesController } from './favorites.controller';

export function createFavoritesRoutes(controller: FavoritesController): Router {
  const router = Router();

  router.use(authenticate, authorize('CUSTOMER', 'SELLER'));
  router.get('/summary', controller.summary);
  router.get('/:type', controller.list);
  router.get('/:type/:id', controller.status);
  router.put('/:type/:id', controller.add);
  router.delete('/:type/:id', controller.remove);

  return router;
}
