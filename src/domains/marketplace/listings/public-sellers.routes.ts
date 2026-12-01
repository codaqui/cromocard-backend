import { Router } from 'express';

import type { PublicSellersController } from './public-sellers.controller';

export function createPublicSellersRoutes(controller: PublicSellersController): Router {
  const router = Router();

  router.get('/', controller.search);

  return router;
}
