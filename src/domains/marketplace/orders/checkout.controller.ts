import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { ok } from '@/shared/utils/http-response';

import type { CheckoutService } from './checkout.service';
import { listingIdParamSchema, shippingQuoteSchema } from './checkout.validator';

export class CheckoutController {
  constructor(private readonly service: CheckoutService) {}

  get = async (req: Request, res: Response): Promise<void> => {
    const { id } = listingIdParamSchema.parse(req.params);
    ok(res, await this.service.getCheckout(id, getAuthenticatedUser(req).id));
  };

  quote = async (req: Request, res: Response): Promise<void> => {
    const { id: listingId } = listingIdParamSchema.parse(req.params);
    const { addressId } = shippingQuoteSchema.parse(req.body);
    ok(
      res,
      await this.service.quote({ listingId, buyerId: getAuthenticatedUser(req).id, addressId }),
    );
  };
}
