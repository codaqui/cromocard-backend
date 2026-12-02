import type { MemberRole } from '@/generated/prisma/enums';

import type { GroupAccess } from '@/domains/community/groups/group-access';
import { GroupNotFoundError } from '@/domains/community/groups/groups.errors';
import type { MembershipRef } from '@/domains/community/groups/groups.types';
import { violatesPlatformRules } from './group-message.policy';
import { GroupSuspendedError, MessageBlockedError } from './group-messages.errors';
import type { GroupMessagesRepository } from './group-messages.repository';
import type {
  ChatGroup,
  GroupChatHeader,
  GroupChatMessage,
  MessagePage,
} from './group-messages.types';
import type { GroupMessagesQuery, SendGroupMessageInput } from './group-messages.validator';

export interface GroupMessageEvent {
  group: ChatGroup;
  message: GroupChatMessage;
  recipientIds: string[];
}

export interface GroupMessageNotifier {
  notifyGroupMessage(event: GroupMessageEvent): Promise<void>;
}

export interface MutedMembersFilter {
  notifiableMembers(groupId: string, userIds: string[]): Promise<string[]>;
}

export interface GroupMessagesServiceDeps {
  repository: GroupMessagesRepository;
  access: GroupAccess;
  mute: MutedMembersFilter;
  notifier: GroupMessageNotifier;
}

export class GroupMessagesService {
  constructor(private readonly deps: GroupMessagesServiceDeps) {}

  async header(ref: MembershipRef): Promise<GroupChatHeader> {
    const { group, role } = await this.chatOf(ref);
    const data = await this.deps.repository.findHeaderData(ref.groupId);
    return { id: group.id, name: group.name, status: group.status, myRole: role, ...data };
  }

  async history(ref: MembershipRef, query: GroupMessagesQuery): Promise<MessagePage> {
    await this.chatOf(ref);
    return this.deps.repository.listMessages(ref.groupId, query);
  }

  async assertCanRead(ref: MembershipRef): Promise<void> {
    await this.chatOf(ref);
  }

  async send(
    authorId: string,
    { groupId, content }: SendGroupMessageInput,
  ): Promise<GroupChatMessage> {
    const { group } = await this.chatOf({ groupId, userId: authorId });
    if (group.status === 'SUSPENDED') throw new GroupSuspendedError();
    if (violatesPlatformRules(content)) throw new MessageBlockedError();
    const message = await this.deps.repository.create({ groupId, authorId, content });
    const memberIds = await this.deps.repository.findOtherMemberIds(groupId, authorId);
    const recipientIds = await this.deps.mute.notifiableMembers(groupId, memberIds);
    await this.deps.notifier.notifyGroupMessage({ group, message, recipientIds });
    return message;
  }

  private async chatOf(ref: MembershipRef): Promise<{ group: ChatGroup; role: MemberRole }> {
    const group = await this.deps.repository.findChatGroup(ref.groupId);
    if (!group) throw new GroupNotFoundError();
    return { group, role: await this.deps.access.assertMember(ref) };
  }
}
