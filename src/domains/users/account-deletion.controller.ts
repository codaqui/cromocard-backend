import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { noContent } from '@/shared/utils/http-response';

import type { AccountDeletionService } from './account-deletion.service';
import { deleteMeSchema } from './users.validator';

export class AccountDeletionController {
  constructor(private readonly service: AccountDeletionService) {}

  deleteMe = async (req: Request, res: Response): Promise<void> => {
    const { id } = getAuthenticatedUser(req);
    await this.service.deleteOwnAccount(id, deleteMeSchema.parse(req.body ?? {}));
    noContent(res);
  };
}
