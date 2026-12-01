import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { ok, paginated } from '@/shared/utils/http-response';

import type { CollectionAlbumDetailService } from './collection-album-detail.service';
import { albumIdParamSchema, listAlbumCardsQuerySchema } from './collection-album-detail.validator';

export class CollectionAlbumDetailController {
  constructor(private readonly service: CollectionAlbumDetailService) {}

  getAlbum = async (req: Request, res: Response): Promise<void> => {
    const { albumId } = albumIdParamSchema.parse(req.params);
    ok(res, await this.service.getAlbum(getAuthenticatedUser(req).id, albumId));
  };

  listCards = async (req: Request, res: Response): Promise<void> => {
    const { albumId } = albumIdParamSchema.parse(req.params);
    const query = listAlbumCardsQuerySchema.parse(req.query);
    const { items, meta } = await this.service.listCards(
      getAuthenticatedUser(req).id,
      albumId,
      query,
    );
    paginated(res, items, meta);
  };
}
