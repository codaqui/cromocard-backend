import { Router } from 'express';

import { authenticate } from '@/shared/middlewares/authenticate';
import { authorize } from '@/shared/middlewares/authorize';

import type { CheckoutController } from './checkout.controller';

export const buyerAccess = [authenticate, authorize('CUSTOMER', 'SELLER')];

export function createCheckoutRoutes(controller: CheckoutController): Router {
  const router = Router();

  router.get('/:id/checkout', ...buyerAccess, controller.get);
  router.post('/:id/shipping-quotes', ...buyerAccess, controller.quote);

  return router;
}
