import { Router } from 'express';

import { authenticate } from '@/shared/middlewares/authenticate';
import { authorize } from '@/shared/middlewares/authorize';

import type { GroupsController } from './groups.controller';

export function createGroupsRoutes(controller: GroupsController): Router {
  const router = Router();

  router.use(authenticate, authorize('CUSTOMER', 'SELLER'));
  router.get('/:id/mute', controller.muteState);
  router.put('/:id/mute', controller.mute);
  router.delete('/:id/mute', controller.unmute);

  return router;
}
