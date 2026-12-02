import { Router } from 'express';

import { authenticate } from '@/shared/middlewares/authenticate';
import { authorize } from '@/shared/middlewares/authorize';

import type { GroupMessagesController } from './group-messages.controller';

export function createGroupMessagesRoutes(controller: GroupMessagesController): Router {
  const router = Router();

  router.get('/:id/chat', authenticate, authorize('CUSTOMER', 'SELLER'), controller.header);
  router.get('/:id/messages', authenticate, authorize('CUSTOMER', 'SELLER'), controller.history);
  router.post(
    '/:id/messages/:messageId/reports',
    authenticate,
    authorize('CUSTOMER', 'SELLER'),
    controller.report,
  );

  return router;
}
