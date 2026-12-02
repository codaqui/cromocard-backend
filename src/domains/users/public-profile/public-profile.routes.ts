import { Router } from 'express';

import type { PublicProfileController } from './public-profile.controller';

export function createPublicProfileRoutes(controller: PublicProfileController): Router {
  const router = Router();

  router.get('/:userId', controller.get);

  return router;
}
