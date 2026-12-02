import { Router } from 'express';

import { authenticate } from '@/shared/middlewares/authenticate';
import { authorize } from '@/shared/middlewares/authorize';

import type { GroupMuteController } from './group-mute.controller';
import type { GroupsController } from './groups.controller';

export function createGroupsRoutes(
  controller: GroupsController,
  mute: GroupMuteController,
): Router {
  const router = Router();

  router.use(authenticate, authorize('CUSTOMER', 'SELLER'));
  router.get('/', controller.list);
  router.get('/:id', controller.detail);
  router.post('/:id/join', controller.join);
  router.get('/:id/mute', mute.muteState);
  router.put('/:id/mute', mute.mute);
  router.delete('/:id/mute', mute.unmute);

  return router;
}
