import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { created, ok, paginated } from '@/shared/utils/http-response';

import type { CustomerCatalogRequestsService } from './customer-catalog-requests.service';
import {
  createCatalogRequestSchema,
  listMyCatalogRequestsQuerySchema,
} from './customer-catalog-requests.validator';

export class CustomerCatalogRequestsController {
  constructor(private readonly service: CustomerCatalogRequestsService) {}

  options = async (_req: Request, res: Response): Promise<void> => {
    ok(res, await this.service.options());
  };

  create = async (req: Request, res: Response): Promise<void> => {
    const input = createCatalogRequestSchema.parse(req.body);
    created(res, await this.service.create(getAuthenticatedUser(req).id, input));
  };

  listMine = async (req: Request, res: Response): Promise<void> => {
    const query = listMyCatalogRequestsQuerySchema.parse(req.query);
    const { items, meta } = await this.service.listMine(getAuthenticatedUser(req).id, query);
    paginated(res, items, meta);
  };
}
