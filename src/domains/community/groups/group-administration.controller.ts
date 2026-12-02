import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { created, noContent, ok, paginated } from '@/shared/utils/http-response';
import { paginationQuerySchema } from '@/shared/utils/pagination';

import type { GroupAdministrationService, MemberTarget } from './group-administration.service';
import type { ReviewDecision } from './group-administration.types';
import type { GroupManagementService } from './group-management.service';
import type { MembershipRef } from './groups.types';
import {
  changeMemberRoleSchema,
  createGroupSchema,
  groupParamsSchema,
  joinRequestParamsSchema,
  listMembersQuerySchema,
  memberParamsSchema,
  messageParamsSchema,
  pinMessageSchema,
  updateGroupSchema,
} from './groups.validator';

function adminOf(req: Request): MembershipRef {
  const { id } = groupParamsSchema.parse(req.params);
  return { groupId: id, userId: getAuthenticatedUser(req).id };
}

function memberTargetOf(req: Request): MemberTarget {
  const { userId } = memberParamsSchema.parse(req.params);
  return { admin: adminOf(req), userId };
}

export class GroupAdministrationController {
  constructor(
    private readonly management: GroupManagementService,
    private readonly administration: GroupAdministrationService,
  ) {}

  create = async (req: Request, res: Response): Promise<void> => {
    const input = createGroupSchema.parse(req.body);
    created(res, await this.management.create(getAuthenticatedUser(req).id, input));
  };

  update = async (req: Request, res: Response): Promise<void> => {
    ok(res, await this.management.update(adminOf(req), updateGroupSchema.parse(req.body)));
  };

  remove = async (req: Request, res: Response): Promise<void> => {
    await this.management.remove(adminOf(req));
    noContent(res);
  };

  listRequests = async (req: Request, res: Response): Promise<void> => {
    const page = paginationQuerySchema.parse(req.query);
    const { items, meta } = await this.administration.listRequests(adminOf(req), page);
    paginated(res, items, meta);
  };

  approve = (req: Request, res: Response) => this.review(req, res, 'APPROVED');

  reject = (req: Request, res: Response) => this.review(req, res, 'REJECTED');

  listMembers = async (req: Request, res: Response): Promise<void> => {
    const query = listMembersQuerySchema.parse(req.query);
    const { items, meta } = await this.administration.listMembers(adminOf(req), query);
    paginated(res, items, meta);
  };

  changeRole = async (req: Request, res: Response): Promise<void> => {
    const { role } = changeMemberRoleSchema.parse(req.body);
    ok(res, await this.administration.changeRole(memberTargetOf(req), role));
  };

  removeMember = async (req: Request, res: Response): Promise<void> => {
    await this.administration.removeMember(memberTargetOf(req));
    noContent(res);
  };

  leave = async (req: Request, res: Response): Promise<void> => {
    await this.administration.leave(adminOf(req));
    noContent(res);
  };

  pin = async (req: Request, res: Response): Promise<void> => {
    const { messageId } = messageParamsSchema.parse(req.params);
    const { pinned } = pinMessageSchema.parse(req.body);
    ok(res, await this.administration.setPin(adminOf(req), messageId, pinned));
  };

  private async review(req: Request, res: Response, decision: ReviewDecision): Promise<void> {
    const { requestId } = joinRequestParamsSchema.parse(req.params);
    ok(res, await this.administration.review(adminOf(req), requestId, decision));
  }
}
