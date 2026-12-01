import { Router } from 'express';

import type { PublicCategoriesController } from './public-categories.controller';

export function createPublicCategoriesRoutes(controller: PublicCategoriesController): Router {
  const router = Router();

  router.get('/default', controller.listDefaults);

  return router;
}
