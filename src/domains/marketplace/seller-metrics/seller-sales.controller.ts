import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { ok } from '@/shared/utils/http-response';

import type { SellerSalesService } from './seller-sales.service';
import { salesSummaryQuerySchema } from './seller-metrics.validator';

export class SellerSalesController {
  constructor(private readonly service: SellerSalesService) {}

  getSummary = async (req: Request, res: Response): Promise<void> => {
    const { id } = getAuthenticatedUser(req);
    ok(res, await this.service.getSummary(id, salesSummaryQuerySchema.parse(req.query)));
  };
}
