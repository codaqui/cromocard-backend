import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { noContent, ok, okWithMeta } from '@/shared/utils/http-response';

import type { NotificationsService } from './notifications.service';
import {
  listNotificationsQuerySchema,
  markUnreadBodySchema,
  notificationIdParamSchema,
} from './notifications.validator';

export class NotificationsController {
  constructor(private readonly service: NotificationsService) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const { items, nextCursor, counts } = await this.service.list(
      getAuthenticatedUser(req).id,
      listNotificationsQuerySchema.parse(req.query),
    );
    okWithMeta(res, items, { nextCursor, counts });
  };

  markAsRead = async (req: Request, res: Response): Promise<void> => {
    const { id } = notificationIdParamSchema.parse(req.params);
    ok(res, await this.service.markAsRead(getAuthenticatedUser(req).id, id));
  };

  markAllAsRead = async (req: Request, res: Response): Promise<void> => {
    ok(res, await this.service.markAllAsRead(getAuthenticatedUser(req).id));
  };

  markAsUnread = async (req: Request, res: Response): Promise<void> => {
    const { ids } = markUnreadBodySchema.parse(req.body);
    ok(res, await this.service.markAsUnread(getAuthenticatedUser(req).id, ids));
  };

  clearAll = async (req: Request, res: Response): Promise<void> => {
    await this.service.clearAll(getAuthenticatedUser(req).id);
    noContent(res);
  };

  remove = async (req: Request, res: Response): Promise<void> => {
    const { id } = notificationIdParamSchema.parse(req.params);
    await this.service.remove(getAuthenticatedUser(req).id, id);
    noContent(res);
  };
}
