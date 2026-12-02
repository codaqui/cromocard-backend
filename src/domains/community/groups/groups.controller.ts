import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { created, ok, paginated } from '@/shared/utils/http-response';

import type { GroupsService } from './groups.service';
import type { MembershipRef } from './groups.types';
import { groupParamsSchema, listGroupsQuerySchema } from './groups.validator';

function membershipOf(req: Request): MembershipRef {
  const { id } = groupParamsSchema.parse(req.params);
  return { groupId: id, userId: getAuthenticatedUser(req).id };
}

export class GroupsController {
  constructor(private readonly service: GroupsService) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const query = listGroupsQuerySchema.parse(req.query);
    const { items, meta } = await this.service.list(getAuthenticatedUser(req).id, query);
    paginated(res, items, meta);
  };

  detail = async (req: Request, res: Response): Promise<void> => {
    ok(res, await this.service.detail(membershipOf(req)));
  };

  join = async (req: Request, res: Response): Promise<void> => {
    const joined = await this.service.join(membershipOf(req));
    const respond = joined.result === 'PENDING' ? created : ok;
    respond(res, joined);
  };
}
