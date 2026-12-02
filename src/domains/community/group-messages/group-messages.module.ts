import { notificationsService } from '@/domains/notifications/notifications.module';
import { prisma } from '@/lib/prisma';
import { runInTransaction } from '@/lib/transaction';

import type { DomainModule } from '@/shared/types/domain-module';

import { groupAccess, groupMuteService } from '@/domains/community/groups/groups.module';
import { PrismaGroupMessageReportsRepository } from './group-message-reports.repository';
import { GroupMessageReportsService } from './group-message-reports.service';
import { PrismaGroupMessageSearchRepository } from './group-message-search.repository';
import { GroupMessageSearchService } from './group-message-search.service';
import { GroupMessagesController } from './group-messages.controller';
import { PrismaGroupMessagesRepository } from './group-messages.repository';
import { createGroupMessagesRoutes } from './group-messages.routes';
import { GroupMessagesService } from './group-messages.service';
import { createGroupChatSocketHandlers } from './group-messages.socket';
import { registerGroupMessagesDocs } from './group-messages.swagger';

export const groupMessagesService = new GroupMessagesService({
  repository: new PrismaGroupMessagesRepository(prisma),
  access: groupAccess,
  mute: groupMuteService,
  notifier: notificationsService,
});

const reportsService = new GroupMessageReportsService({
  repository: new PrismaGroupMessageReportsRepository(prisma),
  access: groupAccess,
  notifier: notificationsService,
  runInTransaction,
});

export const groupMessagesModule: DomainModule = {
  basePath: '/groups',
  router: createGroupMessagesRoutes(
    new GroupMessagesController(
      groupMessagesService,
      reportsService,
      new GroupMessageSearchService(
        new PrismaGroupMessageSearchRepository(prisma),
        groupMessagesService,
      ),
    ),
  ),
  registerDocs: registerGroupMessagesDocs,
};

export const groupChatSocketHandlers = createGroupChatSocketHandlers(groupMessagesService);
