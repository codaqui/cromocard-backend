import { catalogService, defaultCategoriesService } from '@/domains/catalog/catalog.module';
import { categoryRootsService } from '@/domains/catalog/category-roots.module';
import { prisma } from '@/lib/prisma';
import type { DomainModule } from '@/shared/types/domain-module';

import { PrismaCatalogRequestsRepository } from './catalog-requests.repository';
import { CustomerCatalogRequestsController } from './customer-catalog-requests.controller';
import { PrismaCustomerCatalogRequestsRepository } from './customer-catalog-requests.repository';
import {
  createCustomerCatalogRequestsRoutes,
  createMyCatalogRequestsRoutes,
} from './customer-catalog-requests.routes';
import { CustomerCatalogRequestsService } from './customer-catalog-requests.service';
import {
  registerCustomerCatalogRequestsDocs,
  registerMyCatalogRequestsDocs,
} from './customer-catalog-requests.swagger';

const controller = new CustomerCatalogRequestsController(
  new CustomerCatalogRequestsService({
    repository: new PrismaCustomerCatalogRequestsRepository(prisma),
    references: catalogService,
    defaultCategories: defaultCategoriesService,
    categoryRoots: categoryRootsService,
    referenceNames: new PrismaCatalogRequestsRepository(prisma),
  }),
);

export const customerCatalogRequestsModule: DomainModule = {
  basePath: '/catalog-requests',
  router: createCustomerCatalogRequestsRoutes(controller),
  registerDocs: registerCustomerCatalogRequestsDocs,
};

export const myCatalogRequestsModule: DomainModule = {
  basePath: '/me/catalog-requests',
  router: createMyCatalogRequestsRoutes(controller),
  registerDocs: registerMyCatalogRequestsDocs,
};
