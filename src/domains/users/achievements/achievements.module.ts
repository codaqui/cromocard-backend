import { prisma } from '@/lib/prisma';
import type { DomainModule } from '@/shared/types/domain-module';

import { PrismaAchievementGrantsRepository } from './achievement-grants.repository';
import { AchievementGrantsService } from './achievement-grants.service';
import { AchievementsController } from './achievements.controller';
import { PrismaAchievementsRepository } from './achievements.repository';
import { createMyAchievementsRoutes, createPublicAchievementsRoutes } from './achievements.routes';
import { AchievementsService } from './achievements.service';
import { registerMyAchievementsDocs, registerPublicAchievementsDocs } from './achievements.swagger';

const controller = new AchievementsController(
  new AchievementsService(new PrismaAchievementsRepository(prisma)),
);

export const achievementGrantsService = new AchievementGrantsService(
  new PrismaAchievementGrantsRepository(prisma),
);

export const myAchievementsModule: DomainModule = {
  basePath: '/users/me/achievements',
  router: createMyAchievementsRoutes(controller),
  registerDocs: registerMyAchievementsDocs,
};

export const publicAchievementsModule: DomainModule = {
  basePath: '/profiles',
  router: createPublicAchievementsRoutes(controller),
  registerDocs: registerPublicAchievementsDocs,
};
