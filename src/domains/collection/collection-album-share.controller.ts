import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { ok } from '@/shared/utils/http-response';

import { albumIdParamSchema } from './collection-album-detail.validator';
import type { CollectionAlbumShareService } from './collection-album-share.service';
import {
  sharedAlbumParamsSchema,
  updateAlbumShareBodySchema,
} from './collection-album-share.validator';

export class CollectionAlbumShareController {
  constructor(private readonly service: CollectionAlbumShareService) {}

  getShare = async (req: Request, res: Response): Promise<void> => {
    const { albumId } = albumIdParamSchema.parse(req.params);
    ok(res, await this.service.getShare(getAuthenticatedUser(req).id, albumId));
  };

  updateShare = async (req: Request, res: Response): Promise<void> => {
    const { albumId } = albumIdParamSchema.parse(req.params);
    const input = updateAlbumShareBodySchema.parse(req.body);
    ok(res, await this.service.updateShare(getAuthenticatedUser(req).id, albumId, input));
  };

  getSharedAlbum = async (req: Request, res: Response): Promise<void> => {
    const { username, albumId } = sharedAlbumParamsSchema.parse(req.params);
    ok(res, await this.service.getSharedAlbum(username, albumId));
  };
}
