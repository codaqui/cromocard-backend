import { prisma } from '@/lib/prisma';
import type { DomainModule } from '@/shared/types/domain-module';

import { PrismaSellerMetricsRepository } from './seller-metrics.repository';
import { SellerSalesController } from './seller-sales.controller';
import { createSellerSalesRoutes } from './seller-sales.routes';
import { SellerSalesService } from './seller-sales.service';
import { registerSellerSalesDocs } from './seller-sales.swagger';

const sellerSalesService = new SellerSalesService({
  repository: new PrismaSellerMetricsRepository(prisma),
});

export const sellerSalesModule: DomainModule = {
  basePath: '/me/sales-summary',
  router: createSellerSalesRoutes(new SellerSalesController(sellerSalesService)),
  registerDocs: registerSellerSalesDocs,
};
