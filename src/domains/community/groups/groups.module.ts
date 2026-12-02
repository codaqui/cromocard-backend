import { notificationsService } from '@/domains/notifications/notifications.module';
import { prisma } from '@/lib/prisma';
import { runInTransaction } from '@/lib/transaction';
import type { DomainModule } from '@/shared/types/domain-module';

import { GroupAccess } from './group-access';
import { GroupAdminGuard } from './group-admin-guard';
import { GroupAdministrationController } from './group-administration.controller';
import { PrismaGroupAdministrationRepository } from './group-administration.repository';
import { GroupAdministrationService } from './group-administration.service';
import { PrismaGroupManagementRepository } from './group-management.repository';
import { GroupManagementService } from './group-management.service';
import { GroupsController } from './groups.controller';
import { PrismaGroupsRepository } from './groups.repository';
import { createGroupsRoutes } from './groups.routes';
import { GroupsService } from './groups.service';
import { registerGroupAdministrationDocs } from './group-administration.swagger';
import { registerGroupsDocs } from './groups.swagger';

const repository = new PrismaGroupsRepository(prisma);

export const groupsService = new GroupsService({
  repository,
  notifier: notificationsService,
  runInTransaction,
  now: () => new Date(),
});

export const groupAccess = new GroupAccess(repository);

const now = () => new Date();
const guard = new GroupAdminGuard(repository, groupAccess);

const managementService = new GroupManagementService({
  repository: new PrismaGroupManagementRepository(prisma),
  guard,
  now,
});

const administrationService = new GroupAdministrationService({
  repository: new PrismaGroupAdministrationRepository(prisma),
  guard,
  notifier: notificationsService,
  runInTransaction,
  now,
});

const administrationController = new GroupAdministrationController(
  managementService,
  administrationService,
);

export const groupsModule: DomainModule = {
  basePath: '/groups',
  router: createGroupsRoutes(new GroupsController(groupsService), administrationController),
  registerDocs: (registry) => {
    registerGroupsDocs(registry);
    registerGroupAdministrationDocs(registry);
  },
};
