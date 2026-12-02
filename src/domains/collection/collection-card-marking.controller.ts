import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { ok } from '@/shared/utils/http-response';

import type { CollectionCardMarkingService } from './collection-card-marking.service';
import {
  cardIdParamSchema,
  updateCollectionCardBodySchema,
} from './collection-card-marking.validator';

export class CollectionCardMarkingController {
  constructor(private readonly service: CollectionCardMarkingService) {}

  update = async (req: Request, res: Response): Promise<void> => {
    const { cardId } = cardIdParamSchema.parse(req.params);
    const change = updateCollectionCardBodySchema.parse(req.body);
    ok(res, await this.service.update({ userId: getAuthenticatedUser(req).id, cardId }, change));
  };
}
