import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { created, ok } from '@/shared/utils/http-response';

import type { CancelCheckoutService } from './cancel-checkout.service';
import type { OrdersService } from './orders.service';
import { createOrderSchema, orderIdParamSchema } from './orders.validator';

export class OrdersController {
  constructor(
    private readonly service: OrdersService,
    private readonly cancellation: CancelCheckoutService,
  ) {}

  create = async (req: Request, res: Response): Promise<void> => {
    const input = createOrderSchema.parse(req.body);
    created(res, await this.service.create(getAuthenticatedUser(req).id, input));
  };

  get = async (req: Request, res: Response): Promise<void> => {
    const { id } = orderIdParamSchema.parse(req.params);
    ok(res, await this.service.findForBuyer(id, getAuthenticatedUser(req).id));
  };

  cancelCheckout = async (req: Request, res: Response): Promise<void> => {
    const { id } = orderIdParamSchema.parse(req.params);
    ok(res, await this.cancellation.cancel(id, getAuthenticatedUser(req).id));
  };
}
