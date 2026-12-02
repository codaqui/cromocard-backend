import { GroupMessageNotFoundError } from '@/domains/community/groups/groups.errors';
import type { MembershipRef } from '@/domains/community/groups/groups.types';

import type {
  GroupMessageSearchRepository,
  MessageContext,
  SearchPage,
} from './group-message-search.repository';
import type { GroupMessageSearchQuery } from './group-message-search.validator';
import type { GroupMessagesService } from './group-messages.service';

export type ChatReadAccess = Pick<GroupMessagesService, 'assertCanRead'>;

export class GroupMessageSearchService {
  constructor(
    private readonly repository: GroupMessageSearchRepository,
    private readonly readAccess: ChatReadAccess,
  ) {}

  async search(ref: MembershipRef, query: GroupMessageSearchQuery): Promise<SearchPage> {
    await this.readAccess.assertCanRead(ref);
    return this.repository.search(ref.groupId, query);
  }

  async context(ref: MembershipRef, messageId: string): Promise<MessageContext> {
    await this.readAccess.assertCanRead(ref);
    if (!(await this.repository.hasMessage(ref.groupId, messageId)))
      throw new GroupMessageNotFoundError();
    return this.repository.findContext(ref.groupId, messageId);
  }
}
