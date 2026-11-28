import { Router } from 'express';

import { authenticate } from '@/shared/middlewares/authenticate';
import { authorize } from '@/shared/middlewares/authorize';

import type { AddressesController } from './addresses.controller';

export function createAddressesRoutes(controller: AddressesController): Router {
  const router = Router();
  const buyer = [authenticate, authorize('CUSTOMER', 'SELLER')];

  router.get('/addresses', ...buyer, controller.list);
  router.post('/addresses', ...buyer, controller.create);

  return router;
}
