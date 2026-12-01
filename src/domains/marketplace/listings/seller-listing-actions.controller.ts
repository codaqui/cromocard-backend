import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { noContent, ok } from '@/shared/utils/http-response';

import type { OwnedListingKey } from './seller-listing-actions.repository';
import type { SellerListingActionsService } from './seller-listing-actions.service';
import { listingIdParamsSchema, updateListingSchema } from './seller-listings.validator';

function ownedListingKeyOf(req: Request): OwnedListingKey {
  const { id: listingId } = listingIdParamsSchema.parse(req.params);
  return { listingId, sellerId: getAuthenticatedUser(req).id };
}

export class SellerListingActionsController {
  constructor(private readonly service: SellerListingActionsService) {}

  getDetail = async (req: Request, res: Response): Promise<void> => {
    ok(res, await this.service.getDetail(ownedListingKeyOf(req)));
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const key = ownedListingKeyOf(req);
    ok(res, await this.service.update(key, updateListingSchema.parse(req.body)));
  };

  remove = async (req: Request, res: Response): Promise<void> => {
    await this.service.remove(ownedListingKeyOf(req));
    noContent(res);
  };

  pause = async (req: Request, res: Response): Promise<void> => {
    ok(res, await this.service.pause(ownedListingKeyOf(req)));
  };

  reactivate = async (req: Request, res: Response): Promise<void> => {
    ok(res, await this.service.reactivate(ownedListingKeyOf(req)));
  };
}
