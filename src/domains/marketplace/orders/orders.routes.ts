import { Router } from 'express';

import { buyerAccess } from './checkout.routes';
import type { OrdersController } from './orders.controller';

export function createOrdersRoutes(controller: OrdersController): Router {
  const router = Router();

  router.post('/', ...buyerAccess, controller.create);

  return router;
}
