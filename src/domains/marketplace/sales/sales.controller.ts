import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { ok, okWithMeta } from '@/shared/utils/http-response';

import type { SalesService } from './sales.service';
import { listSalesQuerySchema, purchaseLabelSchema, saleIdParamSchema } from './sales.validator';
import type { ShippingLabelService } from './shipping-label.service';

const saleOf = (req: Request) => ({
  id: saleIdParamSchema.parse(req.params).id,
  sellerId: getAuthenticatedUser(req).id,
});

export class SalesController {
  constructor(
    private readonly sales: SalesService,
    private readonly labels: ShippingLabelService,
  ) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const query = listSalesQuerySchema.parse(req.query);
    const { items, meta } = await this.sales.list(getAuthenticatedUser(req).id, query);
    okWithMeta(res, items, meta);
  };

  get = async (req: Request, res: Response): Promise<void> => {
    const { id, sellerId } = saleOf(req);
    ok(res, await this.sales.findDetail(id, sellerId));
  };

  agencies = async (req: Request, res: Response): Promise<void> => {
    const { id, sellerId } = saleOf(req);
    ok(res, await this.labels.agencies(id, sellerId));
  };

  purchaseLabel = async (req: Request, res: Response): Promise<void> => {
    const { id, sellerId } = saleOf(req);
    const body = purchaseLabelSchema.parse(req.body ?? {});
    ok(res, await this.labels.purchase(id, sellerId, body));
  };

  printLabel = async (req: Request, res: Response): Promise<void> => {
    const { id, sellerId } = saleOf(req);
    ok(res, { url: await this.labels.printUrl(id, sellerId) });
  };
}
