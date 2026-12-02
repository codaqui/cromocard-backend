import { Router } from 'express';

import { authenticate } from '@/shared/middlewares/authenticate';
import { authorize } from '@/shared/middlewares/authorize';

import type { SellerSalesController } from './seller-sales.controller';

export function createSellerSalesRoutes(controller: SellerSalesController): Router {
  const router = Router();

  router.use(authenticate, authorize('SELLER'));
  router.get('/', controller.getSummary);

  return router;
}
