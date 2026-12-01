import { prisma } from '@/lib/prisma';
import type { DomainModule } from '@/shared/types/domain-module';

import { PublicSellersController } from './public-sellers.controller';
import { PrismaPublicSellersRepository } from './public-sellers.repository';
import { createPublicSellersRoutes } from './public-sellers.routes';
import { PublicSellersService } from './public-sellers.service';
import { registerPublicSellersDocs } from './public-sellers.swagger';

export const publicSellersModule: DomainModule = {
  basePath: '/sellers',
  router: createPublicSellersRoutes(
    new PublicSellersController(
      new PublicSellersService(new PrismaPublicSellersRepository(prisma)),
    ),
  ),
  registerDocs: registerPublicSellersDocs,
};
