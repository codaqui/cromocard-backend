import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { created, ok, okWithMeta } from '@/shared/utils/http-response';

import type { SellerListingsService } from './seller-listings.service';
import { createListingSchema, listSellerListingsQuerySchema } from './seller-listings.validator';

export class SellerListingsController {
  constructor(private readonly service: SellerListingsService) {}

  getEligibility = async (req: Request, res: Response): Promise<void> => {
    const { id } = getAuthenticatedUser(req);
    ok(res, await this.service.getEligibility(id));
  };

  list = async (req: Request, res: Response): Promise<void> => {
    const { id } = getAuthenticatedUser(req);
    const { items, meta } = await this.service.list(
      id,
      listSellerListingsQuerySchema.parse(req.query),
    );
    okWithMeta(res, items, meta);
  };

  create = async (req: Request, res: Response): Promise<void> => {
    const { id } = getAuthenticatedUser(req);
    created(res, await this.service.create(id, createListingSchema.parse(req.body)));
  };
}
