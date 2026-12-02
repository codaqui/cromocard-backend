import { notificationsService } from '@/domains/notifications/notifications.module';
import { prisma } from '@/lib/prisma';
import { runInTransaction } from '@/lib/transaction';
import type { DomainModule } from '@/shared/types/domain-module';

import { GroupAccess } from './group-access';
import { GroupMuteController } from './group-mute.controller';
import { PrismaGroupMuteRepository } from './group-mute.repository';
import { GroupMuteService } from './group-mute.service';
import { registerGroupMuteDocs } from './group-mute.swagger';
import { GroupsController } from './groups.controller';
import { PrismaGroupsRepository } from './groups.repository';
import { createGroupsRoutes } from './groups.routes';
import { GroupsService } from './groups.service';
import { registerGroupsDocs } from './groups.swagger';

const repository = new PrismaGroupsRepository(prisma);

export const groupsService = new GroupsService({
  repository,
  notifier: notificationsService,
  runInTransaction,
  now: () => new Date(),
});

export const groupAccess = new GroupAccess(repository);

export const groupMuteService = new GroupMuteService({
  groups: repository,
  repository: new PrismaGroupMuteRepository(prisma),
  now: () => new Date(),
});

export const groupsModule: DomainModule = {
  basePath: '/groups',
  router: createGroupsRoutes(
    new GroupsController(groupsService),
    new GroupMuteController(groupMuteService),
  ),
  registerDocs: (registry) => {
    registerGroupsDocs(registry);
    registerGroupMuteDocs(registry);
  },
};
