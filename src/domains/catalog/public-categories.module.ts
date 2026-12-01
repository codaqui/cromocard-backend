import type { DomainModule } from '@/shared/types/domain-module';

import { defaultCategoriesService } from './catalog.module';
import { PublicCategoriesController } from './public-categories.controller';
import { createPublicCategoriesRoutes } from './public-categories.routes';
import { registerPublicCategoriesDocs } from './public-categories.swagger';

export const publicCategoriesModule: DomainModule = {
  basePath: '/categories',
  router: createPublicCategoriesRoutes(new PublicCategoriesController(defaultCategoriesService)),
  registerDocs: registerPublicCategoriesDocs,
};
