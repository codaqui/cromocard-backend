import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { ok } from '@/shared/utils/http-response';

import type { SellerProfileService } from './seller-profile.service';
import { updateSellerProfileSchema } from './seller-profile.validator';

export class SellerProfileController {
  constructor(private readonly service: SellerProfileService) {}

  get = async (req: Request, res: Response): Promise<void> => {
    ok(res, await this.service.get(getAuthenticatedUser(req).id));
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const input = updateSellerProfileSchema.parse(req.body);
    ok(res, await this.service.update(getAuthenticatedUser(req).id, input));
  };
}
