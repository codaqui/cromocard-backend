import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { ok } from '@/shared/utils/http-response';

import type { CardOwnerKey } from './collection-card-marking.repository';
import type { CollectionCardMarkingService } from './collection-card-marking.service';
import {
  cardIdParamSchema,
  updateCollectionCardBodySchema,
} from './collection-card-marking.validator';

function cardKeyOf(req: Request): CardOwnerKey {
  const { cardId } = cardIdParamSchema.parse(req.params);
  return { userId: getAuthenticatedUser(req).id, cardId };
}

export class CollectionCardMarkingController {
  constructor(private readonly service: CollectionCardMarkingService) {}

  update = async (req: Request, res: Response): Promise<void> => {
    const change = updateCollectionCardBodySchema.parse(req.body);
    ok(res, await this.service.update(cardKeyOf(req), change));
  };

  decrement = async (req: Request, res: Response): Promise<void> => {
    ok(res, await this.service.decrement(cardKeyOf(req)));
  };

  remove = async (req: Request, res: Response): Promise<void> => {
    ok(res, await this.service.remove(cardKeyOf(req)));
  };
}
