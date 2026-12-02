import { Router } from 'express';

import { authenticate } from '@/shared/middlewares/authenticate';
import { authorize } from '@/shared/middlewares/authorize';

import type { GroupAdministrationController } from './group-administration.controller';
import type { GroupMuteController } from './group-mute.controller';
import type { GroupsController } from './groups.controller';

export interface GroupsControllers {
  groups: GroupsController;
  mute: GroupMuteController;
  admin: GroupAdministrationController;
}

function addMuteRoutes(router: Router, mute: GroupMuteController): void {
  router.get('/:id/mute', mute.muteState);
  router.put('/:id/mute', mute.mute);
  router.delete('/:id/mute', mute.unmute);
}

function addAdministrationRoutes(router: Router, admin: GroupAdministrationController): void {
  router.post('/', admin.create);
  router.patch('/:id', admin.update);
  router.delete('/:id', admin.remove);
  router.get('/:id/join-requests', admin.listRequests);
  router.post('/:id/join-requests/:requestId/approve', admin.approve);
  router.post('/:id/join-requests/:requestId/reject', admin.reject);
  router.get('/:id/members', admin.listMembers);
  router.patch('/:id/members/:userId', admin.changeRole);
  router.delete('/:id/members/:userId', admin.removeMember);
  router.put('/:id/messages/:messageId/pin', admin.pin);
  router.post('/:id/leave', admin.leave);
}

export function createGroupsRoutes({ groups, mute, admin }: GroupsControllers): Router {
  const router = Router();

  router.use(authenticate, authorize('CUSTOMER', 'SELLER'));
  router.get('/', groups.list);
  router.get('/:id', groups.detail);
  router.post('/:id/join', groups.join);
  addMuteRoutes(router, mute);
  addAdministrationRoutes(router, admin);

  return router;
}
