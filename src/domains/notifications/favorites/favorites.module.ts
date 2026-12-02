import { collectionService } from '@/domains/collection/collection.module';
import { listingsService } from '@/domains/marketplace/listings/listings.module';
import { prisma } from '@/lib/prisma';
import type { DomainModule } from '@/shared/types/domain-module';

import {
  FavoriteAlbumsLister,
  FavoriteCardsLister,
  FavoriteGroupsLister,
} from './favorite-listers';
import { FavoritesController } from './favorites.controller';
import { PrismaFavoritesRepository } from './favorites.repository';
import { createFavoritesRoutes } from './favorites.routes';
import { FavoritesService } from './favorites.service';
import { registerFavoritesDocs } from './favorites.swagger';

const repository = new PrismaFavoritesRepository(prisma);
const service = new FavoritesService(repository, {
  cards: new FavoriteCardsLister(repository, listingsService),
  albums: new FavoriteAlbumsLister(repository, collectionService),
  groups: new FavoriteGroupsLister(repository),
});

export const favoritesModule: DomainModule = {
  basePath: '/me/favorites',
  router: createFavoritesRoutes(new FavoritesController(service)),
  registerDocs: registerFavoritesDocs,
};
