import { Router } from 'express';

import type { PublicAlbumsController } from './public-albums.controller';

export function createPublicAlbumsRoutes(controller: PublicAlbumsController): Router {
  const router = Router();

  router.get('/', controller.listOptions);
  router.get('/:id', controller.getById);
  router.get('/:id/cards', controller.listCards);

  return router;
}
