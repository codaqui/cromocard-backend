import { Router } from 'express';

import { authenticate } from '@/shared/middlewares/authenticate';
import { authorize } from '@/shared/middlewares/authorize';

import type { SalesController } from './sales.controller';

export const SALES_BASE_PATH = '/sales';

const sellerAccess = [authenticate, authorize('SELLER')];

export function createSalesRoutes(controller: SalesController): Router {
  const router = Router();

  router.get('/', ...sellerAccess, controller.list);
  router.get('/:id', ...sellerAccess, controller.get);
  router.get('/:id/agencies', ...sellerAccess, controller.agencies);
  router.post('/:id/shipping-label', ...sellerAccess, controller.purchaseLabel);
  router.get('/:id/shipping-label', ...sellerAccess, controller.printLabel);

  return router;
}
