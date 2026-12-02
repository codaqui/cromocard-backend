import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { ok } from '@/shared/utils/http-response';

import type { AchievementsService } from './achievements.service';
import {
  achievementParamsSchema,
  profileAchievementParamsSchema,
  profileParamsSchema,
} from './achievements.validator';

export class AchievementsController {
  constructor(private readonly service: AchievementsService) {}

  listMine = async (req: Request, res: Response): Promise<void> => {
    ok(res, await this.service.listMine(getAuthenticatedUser(req).id));
  };

  getMine = async (req: Request, res: Response): Promise<void> => {
    const { achievementId } = achievementParamsSchema.parse(req.params);
    ok(res, await this.service.getMine(getAuthenticatedUser(req).id, achievementId));
  };

  listPublic = async (req: Request, res: Response): Promise<void> => {
    const { userId } = profileParamsSchema.parse(req.params);
    ok(res, await this.service.listPublic(userId));
  };

  getPublic = async (req: Request, res: Response): Promise<void> => {
    const { userId, achievementId } = profileAchievementParamsSchema.parse(req.params);
    ok(res, await this.service.getPublic(userId, achievementId));
  };
}
