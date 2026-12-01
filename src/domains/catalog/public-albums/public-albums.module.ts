import { categoryRootsService } from '@/domains/catalog/category-roots.module';
import { prisma } from '@/lib/prisma';

import { PrismaPublicAlbumsRepository } from './public-albums.repository';
import { PublicAlbumsService } from './public-albums.service';

export const publicAlbumsService = new PublicAlbumsService(
  new PrismaPublicAlbumsRepository(prisma),
  categoryRootsService,
);
