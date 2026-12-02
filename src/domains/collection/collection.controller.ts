import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { noContent, ok, okWithMeta } from '@/shared/utils/http-response';

import type { CollectionAlbumsService } from './collection-albums.service';
import type { CollectionService } from './collection.service';
import {
  albumCategoriesQuerySchema,
  collectionAlbumParamsSchema,
  listCollectionAlbumsQuerySchema,
  listCollectionCardsQuerySchema,
} from './collection.validator';

export class CollectionController {
  constructor(
    private readonly service: CollectionService,
    private readonly albums: CollectionAlbumsService,
  ) {}

  getSummary = async (req: Request, res: Response): Promise<void> => {
    ok(res, await this.service.getSummary(getAuthenticatedUser(req).id));
  };

  listCards = async (req: Request, res: Response): Promise<void> => {
    const query = listCollectionCardsQuerySchema.parse(req.query);
    const { items, meta } = await this.service.listCards(getAuthenticatedUser(req).id, query);
    okWithMeta(res, items, meta);
  };

  listAlbums = async (req: Request, res: Response): Promise<void> => {
    const { sort } = listCollectionAlbumsQuerySchema.parse(req.query);
    ok(res, await this.albums.listAlbums(getAuthenticatedUser(req).id, sort));
  };

  removeAlbum = async (req: Request, res: Response): Promise<void> => {
    const { albumId } = collectionAlbumParamsSchema.parse(req.params);
    await this.albums.removeAlbum(getAuthenticatedUser(req).id, albumId);
    noContent(res);
  };

  listAlbumCategories = async (req: Request, res: Response): Promise<void> => {
    const { albumId } = albumCategoriesQuerySchema.parse(req.query);
    ok(res, await this.service.listAlbumCategories(getAuthenticatedUser(req).id, albumId));
  };
}
