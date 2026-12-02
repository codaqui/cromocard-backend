import { notificationsService } from '@/domains/notifications/notifications.module';
import { prisma } from '@/lib/prisma';

import type { DomainModule } from '@/shared/types/domain-module';

import { groupAccess } from '@/domains/community/groups/groups.module';
import { GroupMessagesController } from './group-messages.controller';
import { PrismaGroupMessagesRepository } from './group-messages.repository';
import { createGroupMessagesRoutes } from './group-messages.routes';
import { GroupMessagesService } from './group-messages.service';
import { createGroupChatSocketHandlers } from './group-messages.socket';
import { registerGroupMessagesDocs } from './group-messages.swagger';

export const groupMessagesService = new GroupMessagesService({
  repository: new PrismaGroupMessagesRepository(prisma),
  access: groupAccess,
  notifier: notificationsService,
  now: () => new Date(),
});

export const groupMessagesModule: DomainModule = {
  basePath: '/groups',
  router: createGroupMessagesRoutes(new GroupMessagesController(groupMessagesService)),
  registerDocs: registerGroupMessagesDocs,
};

export const groupChatSocketHandlers = createGroupChatSocketHandlers(groupMessagesService);
