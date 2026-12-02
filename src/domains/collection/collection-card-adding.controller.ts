import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { created, ok } from '@/shared/utils/http-response';

import type { CollectionCardAddingService } from './collection-card-adding.service';
import { addCardBodySchema } from './collection-card-adding.validator';
import { cardIdParamSchema } from './collection-card-marking.validator';

export class CollectionCardAddingController {
  constructor(private readonly service: CollectionCardAddingService) {}

  add = async (req: Request, res: Response): Promise<void> => {
    const addition = addCardBodySchema.parse(req.body);
    created(res, await this.service.add({ userId: getAuthenticatedUser(req).id, ...addition }));
  };

  holding = async (req: Request, res: Response): Promise<void> => {
    const { cardId } = cardIdParamSchema.parse(req.params);
    ok(res, await this.service.holding({ userId: getAuthenticatedUser(req).id, cardId }));
  };
}
