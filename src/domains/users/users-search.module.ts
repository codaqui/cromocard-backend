import { prisma } from '@/lib/prisma';

import { PrismaUsersSearchRepository } from './users-search.repository';
import { UsersSearchService } from './users-search.service';

export const usersSearchService = new UsersSearchService(new PrismaUsersSearchRepository(prisma));
