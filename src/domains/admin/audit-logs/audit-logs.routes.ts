import { Router } from 'express';
import { authorize } from '@/shared/middlewares/authorize';
import { authenticate } from '@/shared/middlewares/authenticate';
import type { AuditLogsController } from './audit-logs.controller';

export function createAuditLogsRoutes(controller: AuditLogsController): Router {
  const router = Router();

  router.use(authenticate, authorize('ADMIN'));
  router.get('/', controller.list);
  router.get('/summary', controller.summary);
  router.get('/export', controller.export);
  router.get('/:id', controller.getById);

  return router;
}
