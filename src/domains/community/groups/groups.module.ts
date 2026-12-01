import { prisma } from '@/lib/prisma';
import type { DomainModule } from '@/shared/types/domain-module';

import { GroupsController } from './groups.controller';
import { PrismaGroupsRepository } from './groups.repository';
import { createGroupsRoutes } from './groups.routes';
import { GroupsService } from './groups.service';
import { registerGroupsDocs } from './groups.swagger';

const groupsService = new GroupsService({
  repository: new PrismaGroupsRepository(prisma),
  now: () => new Date(),
});

export const groupsModule: DomainModule = {
  basePath: '/groups',
  router: createGroupsRoutes(new GroupsController(groupsService)),
  registerDocs: registerGroupsDocs,
};

export { groupsService };
