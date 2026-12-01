import { Router } from 'express';

import { authenticate } from '@/shared/middlewares/authenticate';
import { authorize } from '@/shared/middlewares/authorize';

import type { SellerMetricsController } from './seller-metrics.controller';

export function createSellerMetricsRoutes(controller: SellerMetricsController): Router {
  const router = Router();

  router.use(authenticate, authorize('SELLER'));
  router.get('/', controller.getTopCards);

  return router;
}
