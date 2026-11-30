import { listingsService } from '@/domains/marketplace/listings/listings.module';
import { prisma } from '@/lib/prisma';
import type { DomainModule } from '@/shared/types/domain-module';

import { FavoritesController } from './favorites.controller';
import { PrismaFavoritesRepository } from './favorites.repository';
import { createFavoritesRoutes } from './favorites.routes';
import { FavoritesService } from './favorites.service';
import { registerFavoritesDocs } from './favorites.swagger';

const service = new FavoritesService(new PrismaFavoritesRepository(prisma), listingsService);

export const favoritesModule: DomainModule = {
  basePath: '/me/favorites',
  router: createFavoritesRoutes(new FavoritesController(service)),
  registerDocs: registerFavoritesDocs,
};
