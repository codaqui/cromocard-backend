import { Router } from 'express';

import { authenticate } from '@/shared/middlewares/authenticate';

import type { AchievementsController } from './achievements.controller';

export function createMyAchievementsRoutes(controller: AchievementsController): Router {
  const router = Router();

  router.get('/', authenticate, controller.listMine);
  router.get('/:achievementId', authenticate, controller.getMine);

  return router;
}

export function createPublicAchievementsRoutes(controller: AchievementsController): Router {
  const router = Router();

  router.get('/:userId/achievements', controller.listPublic);
  router.get('/:userId/achievements/:achievementId', controller.getPublic);

  return router;
}
