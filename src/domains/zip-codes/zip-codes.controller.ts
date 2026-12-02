import type { Request, Response } from 'express';

import { ok } from '@/shared/utils/http-response';

import type { ZipCodesService } from './zip-codes.service';
import { zipCodeParamSchema } from './zip-codes.validator';

export class ZipCodesController {
  constructor(private readonly service: ZipCodesService) {}

  lookup = async (req: Request, res: Response): Promise<void> => {
    const { zipCode } = zipCodeParamSchema.parse(req.params);
    ok(res, await this.service.lookup(zipCode));
  };
}
