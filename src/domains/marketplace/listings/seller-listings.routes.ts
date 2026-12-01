import { Router } from 'express';

import { authenticate } from '@/shared/middlewares/authenticate';
import { authorize } from '@/shared/middlewares/authorize';

import type { SellerListingActionsController } from './seller-listing-actions.controller';
import type { SellerListingsController } from './seller-listings.controller';

export function createSellerListingsRoutes(
  controller: SellerListingsController,
  actions: SellerListingActionsController,
): Router {
  const router = Router();

  router.use(authenticate, authorize('SELLER'));
  router.get('/eligibility', controller.getEligibility);
  router.get('/', controller.list);
  router.post('/', controller.create);
  router.get('/:id', actions.getDetail);
  router.patch('/:id', actions.update);
  router.delete('/:id', actions.remove);
  router.post('/:id/pause', actions.pause);
  router.post('/:id/reactivate', actions.reactivate);

  return router;
}
