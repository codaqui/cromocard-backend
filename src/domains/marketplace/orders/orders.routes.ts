import { Router } from 'express';

import { authenticate } from '@/shared/middlewares/authenticate';

import { buyerAccess } from './checkout.routes';
import type { OrdersController } from './orders.controller';

export function createOrdersRoutes(controller: OrdersController): Router {
  const router = Router();

  router.get('/', ...buyerAccess, controller.list);
  router.post('/', ...buyerAccess, controller.create);
  router.get('/:id', authenticate, controller.get);
  router.post('/:id/cancel-checkout', authenticate, controller.cancelCheckout);

  return router;
}
