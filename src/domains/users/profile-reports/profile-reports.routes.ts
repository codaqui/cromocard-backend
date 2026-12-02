import { Router } from 'express';

import { authenticate } from '@/shared/middlewares/authenticate';
import { authorize } from '@/shared/middlewares/authorize';

import type { ProfileReportsController } from './profile-reports.controller';

export function createProfileReportsRoutes(controller: ProfileReportsController): Router {
  const router = Router();

  router.post('/:userId/reports', authenticate, authorize('CUSTOMER', 'SELLER'), controller.report);

  return router;
}
