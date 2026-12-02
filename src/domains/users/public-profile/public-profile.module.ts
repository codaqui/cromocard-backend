import { prisma } from '@/lib/prisma';
import type { DomainModule } from '@/shared/types/domain-module';

import { PublicProfileController } from './public-profile.controller';
import { PrismaPublicProfileRepository } from './public-profile.repository';
import { createPublicProfileRoutes } from './public-profile.routes';
import { PublicProfileService } from './public-profile.service';
import { registerPublicProfileDocs } from './public-profile.swagger';

export const publicProfileModule: DomainModule = {
  basePath: '/profiles',
  router: createPublicProfileRoutes(
    new PublicProfileController(
      new PublicProfileService(new PrismaPublicProfileRepository(prisma)),
    ),
  ),
  registerDocs: registerPublicProfileDocs,
};
