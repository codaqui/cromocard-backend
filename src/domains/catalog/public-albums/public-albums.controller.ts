import type { Request, Response } from 'express';

import { ok, paginated } from '@/shared/utils/http-response';

import type { PublicAlbumsService } from './public-albums.service';
import {
  albumIdParamSchema,
  listAlbumCardsQuerySchema,
  listAlbumOptionsQuerySchema,
} from './public-albums.validator';

export class PublicAlbumsController {
  constructor(private readonly service: PublicAlbumsService) {}

  listOptions = async (req: Request, res: Response): Promise<void> => {
    const query = listAlbumOptionsQuerySchema.parse(req.query);
    const { items, meta } = await this.service.listOptions(query);
    paginated(res, items, meta);
  };

  getById = async (req: Request, res: Response): Promise<void> => {
    const { id } = albumIdParamSchema.parse(req.params);
    ok(res, await this.service.getById(id));
  };

  listCards = async (req: Request, res: Response): Promise<void> => {
    const { id } = albumIdParamSchema.parse(req.params);
    const query = listAlbumCardsQuerySchema.parse(req.query);
    const { items, meta } = await this.service.listCards(id, query);
    paginated(res, items, meta);
  };
}
