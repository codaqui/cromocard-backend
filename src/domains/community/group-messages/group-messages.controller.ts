import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { ok, okWithMeta } from '@/shared/utils/http-response';

import type { MembershipRef } from '@/domains/community/groups/groups.types';
import { groupParamsSchema } from '@/domains/community/groups/groups.validator';
import type { GroupMessagesService } from './group-messages.service';
import { groupMessagesQuerySchema } from './group-messages.validator';

function memberOf(req: Request): MembershipRef {
  const { id } = groupParamsSchema.parse(req.params);
  return { groupId: id, userId: getAuthenticatedUser(req).id };
}

export class GroupMessagesController {
  constructor(private readonly service: GroupMessagesService) {}

  header = async (req: Request, res: Response): Promise<void> => {
    ok(res, await this.service.header(memberOf(req)));
  };

  history = async (req: Request, res: Response): Promise<void> => {
    const query = groupMessagesQuerySchema.parse(req.query);
    const { items, nextCursor } = await this.service.history(memberOf(req), query);
    okWithMeta(res, items, { nextCursor });
  };
}
