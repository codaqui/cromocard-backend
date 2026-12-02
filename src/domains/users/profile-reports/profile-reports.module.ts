import { prisma } from '@/lib/prisma';
import { runInTransaction } from '@/lib/transaction';
import type { DomainModule } from '@/shared/types/domain-module';

import { ProfileReportsController } from './profile-reports.controller';
import { PrismaProfileReportsRepository } from './profile-reports.repository';
import { createProfileReportsRoutes } from './profile-reports.routes';
import { ProfileReportsService } from './profile-reports.service';
import { registerProfileReportsDocs } from './profile-reports.swagger';

export const profileReportsModule: DomainModule = {
  basePath: '/profiles',
  router: createProfileReportsRoutes(
    new ProfileReportsController(
      new ProfileReportsService(new PrismaProfileReportsRepository(prisma), runInTransaction),
    ),
  ),
  registerDocs: registerProfileReportsDocs,
};
