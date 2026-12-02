import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { created, noContent, ok } from '@/shared/utils/http-response';

import type { AddressesService } from './addresses.service';
import {
  addressIdParamSchema,
  createAddressBodySchema,
  updateAddressSchema,
} from './addresses.validator';

const addressIdOf = (req: Request) => addressIdParamSchema.parse(req.params).id;

export class AddressesController {
  constructor(private readonly service: AddressesService) {}

  list = async (req: Request, res: Response): Promise<void> => {
    ok(res, await this.service.list(getAuthenticatedUser(req).id));
  };

  create = async (req: Request, res: Response): Promise<void> => {
    const input = createAddressBodySchema.parse(req.body);
    created(res, await this.service.create(getAuthenticatedUser(req).id, input));
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const changes = updateAddressSchema.parse(req.body);
    const userId = getAuthenticatedUser(req).id;
    ok(res, await this.service.update(userId, addressIdOf(req), changes));
  };

  makePrimary = async (req: Request, res: Response): Promise<void> => {
    ok(res, await this.service.makePrimary(getAuthenticatedUser(req).id, addressIdOf(req)));
  };

  remove = async (req: Request, res: Response): Promise<void> => {
    await this.service.remove(getAuthenticatedUser(req).id, addressIdOf(req));
    noContent(res);
  };
}
