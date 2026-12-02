import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { ok, okWithMeta } from '@/shared/utils/http-response';

import type { AdminOrderCancellationService } from './admin-order-cancellation.service';
import type { AdminOrderReleaseService } from './admin-order-release.service';
import type { AdminOrdersService } from './admin-orders.service';
import {
  adminOrderIdParamSchema,
  cancelAdminOrderSchema,
  listAdminOrdersQuerySchema,
} from './admin-orders.validator';

export interface AdminOrdersControllerDeps {
  orders: AdminOrdersService;
  cancellation: AdminOrderCancellationService;
  release: AdminOrderReleaseService;
}

const orderIdOf = (req: Request) => adminOrderIdParamSchema.parse(req.params).id;

export class AdminOrdersController {
  constructor(private readonly deps: AdminOrdersControllerDeps) {}

  summary = async (_req: Request, res: Response): Promise<void> => {
    ok(res, await this.deps.orders.summary());
  };

  list = async (req: Request, res: Response): Promise<void> => {
    const { items, meta } = await this.deps.orders.list(
      listAdminOrdersQuerySchema.parse(req.query),
    );
    okWithMeta(res, items, meta);
  };

  get = async (req: Request, res: Response): Promise<void> => {
    ok(res, await this.deps.orders.findDetail(orderIdOf(req)));
  };

  cancel = async (req: Request, res: Response): Promise<void> => {
    const orderId = orderIdOf(req);
    const { reason } = cancelAdminOrderSchema.parse(req.body ?? {});
    const adminId = getAuthenticatedUser(req).id;
    ok(res, await this.deps.cancellation.cancel({ orderId, adminId, reason }));
  };

  release = async (req: Request, res: Response): Promise<void> => {
    const orderId = orderIdOf(req);
    ok(res, await this.deps.release.release({ orderId, adminId: getAuthenticatedUser(req).id }));
  };
}
