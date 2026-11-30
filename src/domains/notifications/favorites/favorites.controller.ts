import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { noContent, ok, paginated } from '@/shared/utils/http-response';

import type { FavoritesService } from './favorites.service';
import type { FavoriteRef } from './favorites.types';
import {
  favoriteTargetParamsSchema,
  favoriteTypeParamsSchema,
  listFavoritesQuerySchema,
} from './favorites.validator';

function refOf(req: Request): FavoriteRef {
  const { type, id } = favoriteTargetParamsSchema.parse(req.params);
  return { target: type, id };
}

export class FavoritesController {
  constructor(private readonly service: FavoritesService) {}

  summary = async (req: Request, res: Response): Promise<void> => {
    ok(res, await this.service.summary(getAuthenticatedUser(req).id));
  };

  list = async (req: Request, res: Response): Promise<void> => {
    const { type } = favoriteTypeParamsSchema.parse(req.params);
    const query = listFavoritesQuerySchema.parse(req.query);
    const { items, meta } = await this.service.list(getAuthenticatedUser(req).id, type, query);
    paginated(res, items, meta);
  };

  status = async (req: Request, res: Response): Promise<void> => {
    ok(res, await this.service.status(getAuthenticatedUser(req).id, refOf(req)));
  };

  add = async (req: Request, res: Response): Promise<void> => {
    ok(res, await this.service.add(getAuthenticatedUser(req).id, refOf(req)));
  };

  remove = async (req: Request, res: Response): Promise<void> => {
    await this.service.remove(getAuthenticatedUser(req).id, refOf(req));
    noContent(res);
  };
}
