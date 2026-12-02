import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import { notDeleted } from '@/shared/utils/soft-delete';

import type {
  ChatGroup,
  GroupChatMessage,
  MessagePage,
  NewGroupMessage,
  PinnedSummary,
} from './group-messages.types';
import type { GroupMessagesQuery } from './group-messages.validator';

export interface GroupMessagesRepository {
  findChatGroup(groupId: string): Promise<ChatGroup | null>;
  findHeaderData(groupId: string): Promise<HeaderData>;
  listMessages(groupId: string, query: GroupMessagesQuery): Promise<MessagePage>;
  create(message: NewGroupMessage): Promise<GroupChatMessage>;
  findRecipientIds(groupId: string, authorId: string, now: Date): Promise<string[]>;
}

export interface HeaderData {
  description: string | null;
  memberCount: number;
  pinnedMessage: PinnedSummary | null;
}

const messageSelect = {
  id: true,
  groupId: true,
  contentType: true,
  content: true,
  pinned: true,
  createdAt: true,
  author: {
    select: { id: true, name: true, username: true, profile: { select: { avatarUrl: true } } },
  },
} satisfies Prisma.GroupMessageSelect;

type MessageRow = Prisma.GroupMessageGetPayload<{ select: typeof messageSelect }>;

const toMessage = ({
  author: { profile, ...author },
  ...message
}: MessageRow): GroupChatMessage => ({
  ...message,
  author: { ...author, avatarUrl: profile?.avatarUrl ?? null },
});

const visibleMessages = (groupId: string) => ({ groupId, ...notDeleted, author: notDeleted });

export class PrismaGroupMessagesRepository implements GroupMessagesRepository {
  constructor(private readonly prisma: PrismaClient) {}

  findChatGroup(groupId: string) {
    return this.prisma.group.findFirst({
      where: { id: groupId, ...notDeleted },
      select: { id: true, name: true, status: true },
    });
  }

  async findHeaderData(groupId: string): Promise<HeaderData> {
    const [group, pinned] = await Promise.all([
      this.prisma.group.findUniqueOrThrow({
        where: { id: groupId },
        select: { description: true, _count: { select: { members: { where: notDeleted } } } },
      }),
      this.prisma.groupMessage.findFirst({
        where: { ...visibleMessages(groupId), pinned: true },
        select: { id: true, content: true, author: { select: { name: true, username: true } } },
      }),
    ]);
    return {
      description: group.description,
      memberCount: group._count.members,
      pinnedMessage: pinned,
    };
  }

  listMessages(groupId: string, query: GroupMessagesQuery): Promise<MessagePage> {
    return query.after ? this.listAfter(groupId, query) : this.listBefore(groupId, query);
  }

  private async listBefore(groupId: string, { cursor, limit }: GroupMessagesQuery) {
    const rows = await this.prisma.groupMessage.findMany({
      where: { ...visibleMessages(groupId), ...(cursor && { id: { lt: cursor } }) },
      orderBy: { id: 'desc' },
      take: limit + 1,
      select: messageSelect,
    });
    const page = rows.slice(0, limit);
    const nextCursor = rows.length > limit ? (page.at(-1)?.id ?? null) : null;
    return { items: page.reverse().map(toMessage), nextCursor };
  }

  private async listAfter(groupId: string, { after, limit }: GroupMessagesQuery) {
    const rows = await this.prisma.groupMessage.findMany({
      where: { ...visibleMessages(groupId), id: { gt: after } },
      orderBy: { id: 'asc' },
      take: limit,
      select: messageSelect,
    });
    return { items: rows.map(toMessage), nextCursor: null };
  }

  async create({ groupId, authorId, content }: NewGroupMessage) {
    const row = await this.prisma.groupMessage.create({
      data: { groupId, authorId, content },
      select: messageSelect,
    });
    return toMessage(row);
  }

  async findRecipientIds(groupId: string, authorId: string, now: Date) {
    const members = await this.prisma.groupMember.findMany({
      where: {
        groupId,
        userId: { not: authorId },
        ...notDeleted,
        OR: [{ mutedUntil: null }, { mutedUntil: { lt: now } }],
      },
      select: { userId: true },
    });
    return members.map(({ userId }) => userId);
  }
}
