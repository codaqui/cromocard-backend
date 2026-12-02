import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { ok } from '@/shared/utils/http-response';

import { albumIdParamSchema } from './collection-album-detail.validator';
import type { CollectionAlbumResetService } from './collection-album-reset.service';

export class CollectionAlbumResetController {
  constructor(private readonly service: CollectionAlbumResetService) {}

  reset = async (req: Request, res: Response): Promise<void> => {
    const { albumId } = albumIdParamSchema.parse(req.params);
    ok(res, await this.service.reset({ userId: getAuthenticatedUser(req).id, albumId }));
  };
}
