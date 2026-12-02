import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { created, ok, okWithMeta } from '@/shared/utils/http-response';

import type { MembershipRef } from '@/domains/community/groups/groups.types';
import { groupParamsSchema } from '@/domains/community/groups/groups.validator';
import type { GroupMessageReportsService } from './group-message-reports.service';
import type { GroupMessageSearchService } from './group-message-search.service';
import {
  groupMessageSearchQuerySchema,
  messageContextParamsSchema,
} from './group-message-search.validator';
import {
  groupMessageReportSchema,
  messageReportParamsSchema,
} from './group-message-reports.validator';
import type { GroupMessagesService } from './group-messages.service';
import { groupMessagesQuerySchema } from './group-messages.validator';

function memberOf(req: Request): MembershipRef {
  const { id } = groupParamsSchema.parse(req.params);
  return { groupId: id, userId: getAuthenticatedUser(req).id };
}

export class GroupMessagesController {
  constructor(
    private readonly service: GroupMessagesService,
    private readonly reports: GroupMessageReportsService,
    private readonly searcher: GroupMessageSearchService,
  ) {}

  search = async (req: Request, res: Response): Promise<void> => {
    const query = groupMessageSearchQuerySchema.parse(req.query);
    const { items, ...meta } = await this.searcher.search(memberOf(req), query);
    okWithMeta(res, items, meta);
  };

  context = async (req: Request, res: Response): Promise<void> => {
    const { id, messageId } = messageContextParamsSchema.parse(req.params);
    const ref = { groupId: id, userId: getAuthenticatedUser(req).id };
    const { items, ...meta } = await this.searcher.context(ref, messageId);
    okWithMeta(res, items, meta);
  };

  report = async (req: Request, res: Response): Promise<void> => {
    const { id, messageId } = messageReportParamsSchema.parse(req.params);
    const input = groupMessageReportSchema.parse(req.body);
    const ref = { groupId: id, userId: getAuthenticatedUser(req).id };
    created(res, await this.reports.report(ref, messageId, input));
  };

  header = async (req: Request, res: Response): Promise<void> => {
    ok(res, await this.service.header(memberOf(req)));
  };

  history = async (req: Request, res: Response): Promise<void> => {
    const query = groupMessagesQuerySchema.parse(req.query);
    const { items, nextCursor } = await this.service.history(memberOf(req), query);
    okWithMeta(res, items, { nextCursor });
  };
}
