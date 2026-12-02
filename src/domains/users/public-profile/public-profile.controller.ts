import type { Request, Response } from 'express';

import { ok } from '@/shared/utils/http-response';

import type { PublicProfileService } from './public-profile.service';
import { publicProfileParamsSchema } from './public-profile.validator';

export class PublicProfileController {
  constructor(private readonly service: PublicProfileService) {}

  get = async (req: Request, res: Response): Promise<void> => {
    const { userId } = publicProfileParamsSchema.parse(req.params);
    ok(res, await this.service.get(userId));
  };
}
