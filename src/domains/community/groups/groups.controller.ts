import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { noContent, ok } from '@/shared/utils/http-response';

import { groupParamsSchema, muteGroupBodySchema } from './group-mute.validator';
import type { MemberRef } from './groups.repository';
import type { GroupsService } from './groups.service';

function memberOf(req: Request): MemberRef {
  const { id } = groupParamsSchema.parse(req.params);
  return { groupId: id, userId: getAuthenticatedUser(req).id };
}

export class GroupsController {
  constructor(private readonly service: GroupsService) {}

  muteState = async (req: Request, res: Response): Promise<void> => {
    ok(res, await this.service.muteState(memberOf(req)));
  };

  mute = async (req: Request, res: Response): Promise<void> => {
    const member = memberOf(req);
    const { period } = muteGroupBodySchema.parse(req.body);
    ok(res, await this.service.mute(member, period));
  };

  unmute = async (req: Request, res: Response): Promise<void> => {
    await this.service.unmute(memberOf(req));
    noContent(res);
  };
}
