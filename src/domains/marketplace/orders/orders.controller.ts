import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { created, ok, okWithMeta } from '@/shared/utils/http-response';

import type { BuyerOrderActionsService } from './buyer-order-actions.service';
import type { BuyerOrdersService } from './buyer-orders.service';
import type { CancelCheckoutService } from './cancel-checkout.service';
import type { OrdersService } from './orders.service';
import {
  createOrderSchema,
  listOrdersQuerySchema,
  orderIdParamSchema,
  reportProblemSchema,
} from './orders.validator';

export interface OrdersControllerDeps {
  orders: OrdersService;
  cancellation: CancelCheckoutService;
  buyerOrders: BuyerOrdersService;
  actions: BuyerOrderActionsService;
}

export class OrdersController {
  constructor(private readonly deps: OrdersControllerDeps) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const query = listOrdersQuerySchema.parse(req.query);
    const { items, meta } = await this.deps.buyerOrders.list(getAuthenticatedUser(req).id, query);
    okWithMeta(res, items, meta);
  };

  create = async (req: Request, res: Response): Promise<void> => {
    const input = createOrderSchema.parse(req.body);
    created(res, await this.deps.orders.create(getAuthenticatedUser(req).id, input));
  };

  get = async (req: Request, res: Response): Promise<void> => {
    const { id } = orderIdParamSchema.parse(req.params);
    ok(res, await this.deps.buyerOrders.findDetail(id, getAuthenticatedUser(req).id));
  };

  cancelCheckout = async (req: Request, res: Response): Promise<void> => {
    const { id } = orderIdParamSchema.parse(req.params);
    ok(res, await this.deps.cancellation.cancel(id, getAuthenticatedUser(req).id));
  };

  confirmReceipt = async (req: Request, res: Response): Promise<void> => {
    const { id } = orderIdParamSchema.parse(req.params);
    ok(res, await this.deps.actions.confirmReceipt(id, getAuthenticatedUser(req).id));
  };

  reportProblem = async (req: Request, res: Response): Promise<void> => {
    const { id } = orderIdParamSchema.parse(req.params);
    const { description } = reportProblemSchema.parse(req.body ?? {});
    const buyerId = getAuthenticatedUser(req).id;
    ok(res, await this.deps.actions.reportProblem(id, buyerId, description));
  };
}
