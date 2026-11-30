import type { Request, Response } from 'express';

import { ok, paginated } from '@/shared/utils/http-response';

import type { PublicListingsService } from './public-listings.service';
import { listPublicListingsQuerySchema } from './public-listings.validator';

export class PublicListingsController {
  constructor(private readonly service: PublicListingsService) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const query = listPublicListingsQuerySchema.parse(req.query);
    const { items, meta } = await this.service.listRecent(query);
    paginated(res, items, meta);
  };

  mostWanted = async (_req: Request, res: Response): Promise<void> => {
    ok(res, await this.service.listMostWanted());
  };
}
