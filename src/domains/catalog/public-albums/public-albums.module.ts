import { categoryRootsService } from '@/domains/catalog/category-roots.module';
import { prisma } from '@/lib/prisma';
import type { DomainModule } from '@/shared/types/domain-module';

import { PublicAlbumsController } from './public-albums.controller';
import { PrismaPublicAlbumsRepository } from './public-albums.repository';
import { createPublicAlbumsRoutes } from './public-albums.routes';
import { PublicAlbumsService } from './public-albums.service';
import { registerPublicAlbumsDocs } from './public-albums.swagger';

export const publicAlbumsService = new PublicAlbumsService(
  new PrismaPublicAlbumsRepository(prisma),
  categoryRootsService,
);

export const publicAlbumsModule: DomainModule = {
  basePath: '/albums',
  router: createPublicAlbumsRoutes(new PublicAlbumsController(publicAlbumsService)),
  registerDocs: registerPublicAlbumsDocs,
};

export { visibleAlbumSql, visibleAlbumWhere } from './visible-album';
