import { Router } from 'express';

import { authenticate } from '@/shared/middlewares/authenticate';
import { authorize } from '@/shared/middlewares/authorize';

import type { CustomerCatalogRequestsController } from './customer-catalog-requests.controller';

const customersOnly = [authenticate, authorize('CUSTOMER', 'SELLER')];

/** Clientes e vendedores solicitam; o admin cadastra direto no catálogo (CCD023, L13). */
export function createCustomerCatalogRequestsRoutes(
  controller: CustomerCatalogRequestsController,
): Router {
  const router = Router();

  router.use(...customersOnly);
  router.get('/options', controller.options);
  router.post('/', controller.create);

  return router;
}

export function createMyCatalogRequestsRoutes(
  controller: CustomerCatalogRequestsController,
): Router {
  const router = Router();

  router.use(...customersOnly);
  router.get('/', controller.listMine);

  return router;
}
