import { Router } from 'express';

import { authenticate } from '@/shared/middlewares/authenticate';
import { authorize } from '@/shared/middlewares/authorize';

import type { GroupsController } from './groups.controller';

export function createGroupsRoutes(controller: GroupsController): Router {
  const router = Router();

  router.use(authenticate, authorize('CUSTOMER', 'SELLER'));
  router.get('/', controller.list);
  router.get('/:id', controller.detail);
  router.post('/:id/join', controller.join);

  return router;
}
