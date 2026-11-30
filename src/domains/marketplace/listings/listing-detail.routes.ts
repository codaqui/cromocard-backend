import { Router } from 'express';

import type { ListingDetailController } from './listing-detail.controller';

export function createListingDetailRoutes(controller: ListingDetailController): Router {
  const router = Router();

  router.get('/:id', controller.get);

  return router;
}
