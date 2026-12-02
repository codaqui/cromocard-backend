import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { noContent, ok } from '@/shared/utils/http-response';

import type { GroupMuteService } from './group-mute.service';
import { muteGroupBodySchema } from './group-mute.validator';
import type { MembershipRef } from './groups.types';
import { groupParamsSchema } from './groups.validator';

function memberOf(req: Request): MembershipRef {
  const { id } = groupParamsSchema.parse(req.params);
  return { groupId: id, userId: getAuthenticatedUser(req).id };
}

export class GroupMuteController {
  constructor(private readonly service: GroupMuteService) {}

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
