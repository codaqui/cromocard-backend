import { logger } from '@/config/logger';
import { notificationsService } from '@/domains/notifications/notifications.module';
import { prisma } from '@/lib/prisma';
import { socketEmitter } from '@/lib/socket-emitter';
import { runInTransaction } from '@/lib/transaction';
import type { DomainModule } from '@/shared/types/domain-module';

import { GroupAccess } from './group-access';
import { GroupAdminGuard } from './group-admin-guard';
import { GroupAdministrationController } from './group-administration.controller';
import { PrismaGroupAdministrationRepository } from './group-administration.repository';
import { GroupAdministrationService } from './group-administration.service';
import { registerGroupAdministrationDocs } from './group-administration.swagger';
import { SocketGroupChatRooms } from './group-chat-rooms';
import { PrismaGroupManagementRepository } from './group-management.repository';
import { GroupManagementService } from './group-management.service';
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
const now = () => new Date();

export const groupsService = new GroupsService({
  repository,
  notifier: notificationsService,
  runInTransaction,
  now,
});

export const groupAccess = new GroupAccess(repository);

export const groupMuteService = new GroupMuteService({
  groups: repository,
  repository: new PrismaGroupMuteRepository(prisma),
  now,
});

const guard = new GroupAdminGuard(repository, groupAccess);
const chatRooms = new SocketGroupChatRooms(socketEmitter, logger);

const managementService = new GroupManagementService({
  repository: new PrismaGroupManagementRepository(prisma),
  guard,
  rooms: chatRooms,
  now,
});

const administrationService = new GroupAdministrationService({
  repository: new PrismaGroupAdministrationRepository(prisma),
  memberships: repository,
  guard,
  rooms: chatRooms,
  notifier: notificationsService,
  runInTransaction,
  now,
});

export const groupsModule: DomainModule = {
  basePath: '/groups',
  router: createGroupsRoutes({
    groups: new GroupsController(groupsService),
    mute: new GroupMuteController(groupMuteService),
    admin: new GroupAdministrationController(managementService, administrationService),
  }),
  registerDocs: (registry) => {
    registerGroupsDocs(registry);
    registerGroupMuteDocs(registry);
    registerGroupAdministrationDocs(registry);
  },
};
