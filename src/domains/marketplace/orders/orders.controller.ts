import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { created } from '@/shared/utils/http-response';

import type { OrdersService } from './orders.service';
import { createOrderSchema } from './orders.validator';

export class OrdersController {
  constructor(private readonly service: OrdersService) {}

  create = async (req: Request, res: Response): Promise<void> => {
    const input = createOrderSchema.parse(req.body);
    created(res, await this.service.create(getAuthenticatedUser(req).id, input));
  };
}
