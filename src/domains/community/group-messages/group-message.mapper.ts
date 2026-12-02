import type { Prisma } from '@/generated/prisma/client';
import { notDeleted } from '@/shared/utils/soft-delete';

import type { GroupChatMessage } from './group-messages.types';

export const messageSelect = {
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

export const toMessage = ({
  author: { profile, ...author },
  ...message
}: MessageRow): GroupChatMessage => ({
  ...message,
  author: { ...author, avatarUrl: profile?.avatarUrl ?? null },
});

export const cursorAfter = (rows: readonly { id: string }[], limit: number): string | null =>
  rows.length > limit ? (rows[limit - 1] as { id: string }).id : null;

export const visibleMessages = (groupId: string) => ({
  groupId,
  ...notDeleted,
  author: notDeleted,
});
