import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { ok, paginated } from '@/shared/utils/http-response';

import type { CollectionSharingService } from './collection-sharing.service';
import {
  sharedAlbumCardsParamsSchema,
  sharedAlbumCardsQuerySchema,
  sharedCollectionParamsSchema,
  updateCollectionPrivacySchema,
} from './collection.validator';
import type { SharedCollectionService } from './shared-collection.service';

export class CollectionSharingController {
  constructor(
    private readonly sharing: CollectionSharingService,
    private readonly shared: SharedCollectionService,
  ) {}

  getSharing = async (req: Request, res: Response): Promise<void> => {
    ok(res, await this.sharing.getSharing(getAuthenticatedUser(req).id));
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const input = updateCollectionPrivacySchema.parse(req.body);
    ok(res, await this.sharing.updateSharing(getAuthenticatedUser(req).id, input));
  };

  generateShareLink = async (req: Request, res: Response): Promise<void> => {
    ok(res, await this.sharing.generateShareLink(getAuthenticatedUser(req).id));
  };

  getShared = async (req: Request, res: Response): Promise<void> => {
    const { username } = sharedCollectionParamsSchema.parse(req.params);
    ok(res, await this.shared.getSharedCollection(username));
  };

  listSharedAlbumCards = async (req: Request, res: Response): Promise<void> => {
    const { username, albumId } = sharedAlbumCardsParamsSchema.parse(req.params);
    const query = sharedAlbumCardsQuerySchema.parse(req.query);
    const { items, meta } = await this.shared.listAlbumCards(username, albumId, query);
    paginated(res, items, meta);
  };
}
