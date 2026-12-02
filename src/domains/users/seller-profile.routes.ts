import { Router } from 'express';

import { authenticate } from '@/shared/middlewares/authenticate';
import { authorize } from '@/shared/middlewares/authorize';

import type { SellerProfileController } from './seller-profile.controller';

export function createSellerProfileRoutes(controller: SellerProfileController): Router {
  const router = Router();

  router.use(authenticate, authorize('SELLER'));
  router.get('/', controller.get);
  router.patch('/', controller.update);

  return router;
}
