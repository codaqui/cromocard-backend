import { prisma } from '@/lib/prisma';
import type { DomainModule } from '@/shared/types/domain-module';

import { SellerProfileController } from './seller-profile.controller';
import { PrismaSellerProfileRepository } from './seller-profile.repository';
import { createSellerProfileRoutes } from './seller-profile.routes';
import { SellerProfileService } from './seller-profile.service';
import { registerSellerProfileDocs } from './seller-profile.swagger';

const sellerProfileService = new SellerProfileService(new PrismaSellerProfileRepository(prisma));

export const sellerProfileModule: DomainModule = {
  basePath: '/me/seller-profile',
  router: createSellerProfileRoutes(new SellerProfileController(sellerProfileService)),
  registerDocs: registerSellerProfileDocs,
};
