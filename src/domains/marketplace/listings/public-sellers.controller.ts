import type { Request, Response } from 'express';

import { paginated } from '@/shared/utils/http-response';

import type { PublicSellersService } from './public-sellers.service';
import { searchSellersQuerySchema } from './public-sellers.validator';

export class PublicSellersController {
  constructor(private readonly service: PublicSellersService) {}

  search = async (req: Request, res: Response): Promise<void> => {
    const { items, meta } = await this.service.search(searchSellersQuerySchema.parse(req.query));
    paginated(res, items, meta);
  };
}
