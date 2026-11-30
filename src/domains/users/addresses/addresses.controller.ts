import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { created, ok } from '@/shared/utils/http-response';

import type { AddressesService } from './addresses.service';
import { createAddressSchema } from './addresses.validator';

export class AddressesController {
  constructor(private readonly service: AddressesService) {}

  list = async (req: Request, res: Response): Promise<void> => {
    ok(res, await this.service.list(getAuthenticatedUser(req).id));
  };

  create = async (req: Request, res: Response): Promise<void> => {
    const input = createAddressSchema.parse(req.body);
    created(res, await this.service.create(getAuthenticatedUser(req).id, input));
  };
}
