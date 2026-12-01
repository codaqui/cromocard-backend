import { prisma } from '@/lib/prisma';
import type { DomainModule } from '@/shared/types/domain-module';

import { SellerMetricsController } from './seller-metrics.controller';
import { PrismaSellerMetricsRepository } from './seller-metrics.repository';
import { createSellerMetricsRoutes } from './seller-metrics.routes';
import { SellerMetricsService } from './seller-metrics.service';
import { registerSellerMetricsDocs } from './seller-metrics.swagger';

const sellerMetricsService = new SellerMetricsService({
  repository: new PrismaSellerMetricsRepository(prisma),
});

export const sellerMetricsModule: DomainModule = {
  basePath: '/me/top-cards',
  router: createSellerMetricsRoutes(new SellerMetricsController(sellerMetricsService)),
  registerDocs: registerSellerMetricsDocs,
};
