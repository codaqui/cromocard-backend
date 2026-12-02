import type { PrismaClient } from '@/generated/prisma/client';
import {
  GroupAccessType,
  GroupStatus,
  MemberRole,
  MessageContentType,
  ReportStatus,
  ReportTargetType,
} from '@/generated/prisma/enums';
import { z } from '@/lib/zod';

import { cardIdOf } from './catalog.seed';
import { daysFromNow, loadSeedData, seedKey } from './load-seed-data';
import { keyResolver, optional, SeedNamespace, seedId } from './seed-id';
import { userIdOf } from './users.seed';

const groupsSchema = z.array(
  z.object({
    key: seedKey,
    creator: seedKey,
    name: z.string().max(120),
    description: z.string().optional(),
    coverImageUrl: z.url().max(255).optional(),
    accessType: z.enum(GroupAccessType),
    status: z.enum(GroupStatus).optional(),
    members: z.array(
      z.object({
        user: seedKey,
        role: z.enum(MemberRole).optional(),
        mutedDays: z.number().int().min(1).optional(),
      }),
    ),
    joinRequests: z.array(z.object({ user: seedKey })).default([]),
  }),
);

const messagesSchema = z.array(
  z.object({
    key: seedKey,
    group: seedKey,
    author: seedKey,
    replyTo: seedKey.optional(),
    card: seedKey.optional(),
    contentType: z.enum(MessageContentType).optional(),
    content: z.string(),
    pinned: z.boolean().default(false),
  }),
);

const reportsSchema = z.array(
  z.object({
    key: seedKey,
    reporter: seedKey,
    moderator: seedKey.optional(),
    targetType: z.enum(ReportTargetType),
    targetUser: seedKey.optional(),
    groupMessage: seedKey.optional(),
    reason: z.string().max(90),
    description: z.string().max(500).optional(),
    status: z.enum(ReportStatus).optional(),
    resolvedAt: z.iso.datetime().optional(),
  }),
);

const groups = loadSeedData('groups.json', groupsSchema);
const messages = loadSeedData('group-messages.json', messagesSchema);
const reports = loadSeedData('reports.json', reportsSchema);

export const groupIdOf = keyResolver(SeedNamespace.groups, groups, 'groups.json');
const messageIdOf = keyResolver(SeedNamespace.groupMessages, messages, 'group-messages.json');
export const reportIdOf = keyResolver(SeedNamespace.reports, reports, 'reports.json');

export const groupMembersSeed = groups.flatMap(({ key, members }) =>
  members.map(({ user, role, mutedDays }) => ({
    id: seedId(SeedNamespace.groupMembers, `${key}:${user}`),
    groupId: groupIdOf(key),
    userId: userIdOf(user),
    role,
    mutedUntil: mutedDays ? daysFromNow(mutedDays) : undefined,
  })),
);

const toJoinRequests = ({ key, joinRequests }: (typeof groups)[number]) =>
  joinRequests.map(({ user }) => ({
    id: seedId(SeedNamespace.groupJoinRequests, `${key}:${user}`),
    groupId: groupIdOf(key),
    userId: userIdOf(user),
  }));

const toGroupData = ({
  key,
  creator,
  name,
  description,
  coverImageUrl,
  accessType,
  status,
}: (typeof groups)[number]) => ({
  id: groupIdOf(key),
  creatorId: userIdOf(creator),
  name,
  description,
  coverImageUrl,
  accessType,
  status,
});

async function seedGroups(prisma: PrismaClient) {
  for (const data of groups.map(toGroupData)) {
    await prisma.group.upsert({ where: { id: data.id }, create: data, update: data });
  }
  for (const member of groupMembersSeed) {
    await prisma.groupMember.upsert({ where: { id: member.id }, create: member, update: member });
  }
  for (const request of groups.flatMap(toJoinRequests)) {
    await prisma.groupJoinRequest.upsert({
      where: { id: request.id },
      create: request,
      update: {},
    });
  }
}

const SEED_PINNED_AT = new Date('2026-11-30T12:00:00Z');

const toMessageData = ({
  key,
  group,
  author,
  replyTo,
  card,
  ...message
}: (typeof messages)[number]) => ({
  ...message,
  id: messageIdOf(key),
  groupId: groupIdOf(group),
  authorId: userIdOf(author),
  replyToId: optional(messageIdOf)(replyTo),
  cardId: optional(cardIdOf)(card),
  pinnedById: message.pinned ? userIdOf(author) : null,
  pinnedAt: message.pinned ? SEED_PINNED_AT : null,
});

const toReportData = ({
  key,
  reporter,
  moderator,
  targetUser,
  groupMessage,
  resolvedAt,
  ...report
}: (typeof reports)[number]) => ({
  ...report,
  id: reportIdOf(key),
  reporterId: userIdOf(reporter),
  moderatorId: optional(userIdOf)(moderator),
  targetUserId: optional(userIdOf)(targetUser),
  groupMessageId: optional(messageIdOf)(groupMessage),
  resolvedAt: resolvedAt ? new Date(resolvedAt) : undefined,
});

export async function seedCommunity(prisma: PrismaClient): Promise<void> {
  await seedGroups(prisma);
  for (const data of messages.map(toMessageData)) {
    await prisma.groupMessage.upsert({ where: { id: data.id }, create: data, update: data });
  }
  for (const data of reports.map(toReportData)) {
    await prisma.report.upsert({ where: { id: data.id }, create: data, update: data });
  }
}
