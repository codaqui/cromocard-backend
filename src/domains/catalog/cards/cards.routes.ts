import { Router } from 'express';

import { authenticate } from '@/shared/middlewares/authenticate';
import { authorize } from '@/shared/middlewares/authorize';

import type { CardsController } from './cards.controller';

export function createCardsRoutes(controller: CardsController): Router {
  const router = Router();

  router.get('/search', authenticate, authorize('CUSTOMER', 'SELLER'), controller.search);
  router.get('/:id', controller.getProfile);
  router.get('/:id/listings', controller.listListings);

  return router;
}
