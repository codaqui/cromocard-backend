import { prisma } from '@/lib/prisma';

import { PrismaGroupsSearchRepository } from './groups-search.repository';
import { GroupsSearchService } from './groups-search.service';

export const groupsSearchService = new GroupsSearchService(
  new PrismaGroupsSearchRepository(prisma),
);
