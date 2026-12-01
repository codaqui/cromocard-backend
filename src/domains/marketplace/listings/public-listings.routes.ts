import { Router } from 'express';

import type { PublicListingsController } from './public-listings.controller';

export function createPublicListingsRoutes(controller: PublicListingsController): Router {
  const router = Router();

  router.get('/', controller.list);
  router.get('/most-wanted', controller.mostWanted);

  return router;
}
