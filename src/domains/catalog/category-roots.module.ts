import { prisma } from '@/lib/prisma';

import { PrismaCategoryRootsRepository } from './category-roots.repository';
import { CategoryRootsService } from './category-roots.service';

export const categoryRootsService = new CategoryRootsService(
  new PrismaCategoryRootsRepository(prisma),
);
