import type { Request, Response } from 'express';

import { ok } from '@/shared/utils/http-response';

import type { ListingDetailService } from './listing-detail.service';
import { listingIdParamSchema } from './listing-detail.validator';

export class ListingDetailController {
  constructor(private readonly service: ListingDetailService) {}

  get = async (req: Request, res: Response): Promise<void> => {
    const { id } = listingIdParamSchema.parse(req.params);
    ok(res, await this.service.getDetail(id));
  };
}
