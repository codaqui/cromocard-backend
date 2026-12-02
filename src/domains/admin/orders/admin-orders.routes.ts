import { Router } from 'express';

import { authenticate } from '@/shared/middlewares/authenticate';
import { authorize } from '@/shared/middlewares/authorize';

import type { AdminOrdersController } from './admin-orders.controller';

export const ADMIN_ORDERS_BASE_PATH = '/admin/orders';

export function createAdminOrdersRoutes(controller: AdminOrdersController): Router {
  const router = Router();

  router.use(authenticate, authorize('ADMIN'));
  router.get('/summary', controller.summary);
  router.get('/', controller.list);
  router.get('/:id', controller.get);
  router.post('/:id/cancel', controller.cancel);
  router.post('/:id/release', controller.release);

  return router;
}
