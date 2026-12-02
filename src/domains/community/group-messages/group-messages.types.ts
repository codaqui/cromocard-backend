import type { GroupStatus, MemberRole, MessageContentType } from '@/generated/prisma/enums';

export interface MessageAuthor {
  id: string;
  name: string;
  username: string | null;
  avatarUrl: string | null;
}

export interface GroupChatMessage {
  id: string;
  groupId: string;
  contentType: MessageContentType;
  content: string | null;
  pinned: boolean;
  createdAt: Date;
  author: MessageAuthor;
}

export interface PinnedSummary {
  id: string;
  content: string | null;
  author: { name: string; username: string | null };
}

export interface ChatGroup {
  id: string;
  name: string;
  status: GroupStatus;
}

export interface GroupChatHeader {
  id: string;
  name: string;
  description: string | null;
  status: GroupStatus;
  memberCount: number;
  myRole: MemberRole;
  pinnedMessage: PinnedSummary | null;
}

export interface MessagePage {
  items: GroupChatMessage[];
  nextCursor: string | null;
}

export interface NewGroupMessage {
  groupId: string;
  authorId: string;
  content: string;
}
