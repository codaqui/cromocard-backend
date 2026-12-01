import { Router } from 'express';

import type { SearchController } from './search.controller';

export function createSearchRoutes(controller: SearchController): Router {
  const router = Router();

  router.get('/', controller.summary);
  router.get('/cards', controller.cards);
  router.get('/users', controller.tab('users'));
  router.get('/groups', controller.tab('groups'));
  router.get('/albums', controller.tab('albums'));

  return router;
}
