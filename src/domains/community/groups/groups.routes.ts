import { Router } from 'express';

import { authenticate } from '@/shared/middlewares/authenticate';
import { authorize } from '@/shared/middlewares/authorize';

import type { GroupAdministrationController } from './group-administration.controller';
import type { GroupsController } from './groups.controller';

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

export function createGroupsRoutes(
  controller: GroupsController,
  admin: GroupAdministrationController,
): Router {
  const router = Router();

  router.use(authenticate, authorize('CUSTOMER', 'SELLER'));
  router.get('/', controller.list);
  router.get('/:id', controller.detail);
  router.post('/:id/join', controller.join);
  addAdministrationRoutes(router, admin);

  return router;
}
