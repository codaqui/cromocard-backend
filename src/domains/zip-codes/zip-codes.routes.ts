import { Router } from 'express';

import { authenticate } from '@/shared/middlewares/authenticate';
import { authorize } from '@/shared/middlewares/authorize';

import type { ZipCodesController } from './zip-codes.controller';

export function createZipCodesRoutes(controller: ZipCodesController): Router {
  const router = Router();

  router.get('/:zipCode', authenticate, authorize('CUSTOMER', 'SELLER'), controller.lookup);

  return router;
}
