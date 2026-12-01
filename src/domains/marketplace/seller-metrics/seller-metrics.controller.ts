import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { okWithMeta } from '@/shared/utils/http-response';

import type { SellerMetricsService } from './seller-metrics.service';
import { topCardsQuerySchema } from './seller-metrics.validator';

export class SellerMetricsController {
  constructor(private readonly service: SellerMetricsService) {}

  getTopCards = async (req: Request, res: Response): Promise<void> => {
    const { id } = getAuthenticatedUser(req);
    const { items, meta } = await this.service.getTopCards(
      id,
      topCardsQuerySchema.parse(req.query),
    );
    okWithMeta(res, items, meta);
  };
}
