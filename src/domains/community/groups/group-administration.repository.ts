import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import { MemberRole, RequestStatus } from '@/generated/prisma/enums';
import type { Transaction } from '@/lib/transaction';
import { type PaginationQuery, toSkipTake } from '@/shared/utils/pagination';
import { notDeleted } from '@/shared/utils/soft-delete';

import type {
  JoinRequestView,
  MemberSearch,
  MemberView,
  PendingRequest,
  PinChange,
  PinnedMessage,
  ReviewDecision,
} from './group-administration.types';
import type { MembershipRef } from './groups.types';

export interface GroupAdministrationRepository {
  findPendingRequests(groupId: string, page: PaginationQuery): Promise<Page<JoinRequestView>>;
  findRequest(groupId: string, requestId: string, tx: Transaction): Promise<PendingRequest | null>;
  review(request: PendingRequest, decision: Review, tx: Transaction): Promise<JoinRequestView>;
  restoreMember(ref: MembershipRef, tx: Transaction): Promise<void>;
  findMembers(search: MemberSearch): Promise<Page<MemberView>>;
  findMember(ref: MembershipRef, tx: Transaction): Promise<MemberView | null>;
  countAdmins(groupId: string, tx: Transaction): Promise<number>;
  findCreatorId(groupId: string, tx: Transaction): Promise<string>;
  changeRole(ref: MembershipRef, role: MemberRole, tx: Transaction): Promise<MemberView>;
  removeMember(ref: MembershipRef, now: Date, tx: Transaction): Promise<void>;
  lockGroup(groupId: string, tx: Transaction): Promise<void>;
  hasMessage(groupId: string, messageId: string): Promise<boolean>;
  setPin(change: PinChange, tx: Transaction): Promise<PinnedMessage>;
}

export interface Page<T> {
  items: T[];
  total: number;
}

export interface Review {
  status: ReviewDecision;
  reviewedById: string;
  now: Date;
}

const requestSelect = {
  id: true,
  status: true,
  createdAt: true,
  reviewedAt: true,
  user: {
    select: {
      id: true,
      name: true,
      username: true,
      profile: { select: { city: true, avatarUrl: true } },
    },
  },
} satisfies Prisma.GroupJoinRequestSelect;

type RequestRow = Prisma.GroupJoinRequestGetPayload<{ select: typeof requestSelect }>;

const toRequestView = ({
  user: { profile, ...user },
  ...request
}: RequestRow): JoinRequestView => ({
  ...request,
  user: { ...user, city: profile?.city ?? null, avatarUrl: profile?.avatarUrl ?? null },
});

const memberSelect = {
  userId: true,
  role: true,
  createdAt: true,
  user: { select: { name: true, username: true, profile: { select: { avatarUrl: true } } } },
} satisfies Prisma.GroupMemberSelect;

type MemberRow = Prisma.GroupMemberGetPayload<{ select: typeof memberSelect }>;

const toMemberView = ({ user, createdAt, ...member }: MemberRow): MemberView => ({
  ...member,
  name: user.name,
  username: user.username,
  avatarUrl: user.profile?.avatarUrl ?? null,
  joinedAt: createdAt,
});

const pinSelect = {
  id: true,
  pinned: true,
  pinnedAt: true,
  pinnedBy: { select: { id: true, name: true } },
} satisfies Prisma.GroupMessageSelect;

function memberSearchWhere({ groupId, search }: MemberSearch): Prisma.GroupMemberWhereInput {
  const where = { groupId, ...notDeleted };
  if (!search) return where;
  const contains = { contains: search.replace(/^@/, ''), mode: 'insensitive' as const };
  return { ...where, user: { OR: [{ name: contains }, { username: contains }] } };
}

const memberKey = ({ groupId, userId }: MembershipRef) => ({ groupId_userId: { groupId, userId } });

export class PrismaGroupAdministrationRepository implements GroupAdministrationRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findPendingRequests(groupId: string, page: PaginationQuery) {
    const where = { groupId, status: RequestStatus.PENDING, ...notDeleted };
    const [rows, total] = await Promise.all([
      this.prisma.groupJoinRequest.findMany({
        where,
        select: requestSelect,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        ...toSkipTake(page),
      }),
      this.prisma.groupJoinRequest.count({ where }),
    ]);
    return { items: rows.map(toRequestView), total };
  }

  findRequest(groupId: string, requestId: string, tx: Transaction) {
    return tx.groupJoinRequest.findFirst({
      where: { id: requestId, groupId, ...notDeleted },
      select: { id: true, userId: true, status: true },
    });
  }

  async review(request: PendingRequest, { status, reviewedById, now }: Review, tx: Transaction) {
    const row = await tx.groupJoinRequest.update({
      where: { id: request.id },
      data: { status, reviewedById, reviewedAt: now },
      select: requestSelect,
    });
    return toRequestView(row);
  }

  async restoreMember(ref: MembershipRef, tx: Transaction) {
    await tx.groupMember.upsert({
      where: memberKey(ref),
      create: ref,
      update: { deletedAt: null, role: MemberRole.MEMBER, mutedUntil: null },
    });
  }

  async findMembers(search: MemberSearch) {
    const where = memberSearchWhere(search);
    const [rows, total] = await Promise.all([
      this.prisma.groupMember.findMany({
        where,
        select: memberSelect,
        orderBy: [{ role: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        ...toSkipTake(search),
      }),
      this.prisma.groupMember.count({ where }),
    ]);
    return { items: rows.map(toMemberView), total };
  }

  async findMember({ groupId, userId }: MembershipRef, tx: Transaction) {
    const row = await tx.groupMember.findFirst({
      where: { groupId, userId, ...notDeleted },
      select: memberSelect,
    });
    return row ? toMemberView(row) : null;
  }

  countAdmins(groupId: string, tx: Transaction) {
    return tx.groupMember.count({ where: { groupId, role: MemberRole.ADMIN, ...notDeleted } });
  }

  async findCreatorId(groupId: string, tx: Transaction) {
    const group = await tx.group.findUniqueOrThrow({
      where: { id: groupId },
      select: { creatorId: true },
    });
    return group.creatorId;
  }

  async changeRole(ref: MembershipRef, role: MemberRole, tx: Transaction) {
    const row = await tx.groupMember.update({
      where: memberKey(ref),
      data: { role },
      select: memberSelect,
    });
    return toMemberView(row);
  }

  async removeMember(ref: MembershipRef, now: Date, tx: Transaction) {
    await tx.groupMember.update({ where: memberKey(ref), data: { deletedAt: now } });
  }

  async lockGroup(groupId: string, tx: Transaction) {
    await tx.$queryRaw`SELECT id FROM groups WHERE id = ${groupId}::uuid FOR UPDATE`;
  }

  async hasMessage(groupId: string, messageId: string) {
    const count = await this.prisma.groupMessage.count({
      where: { id: messageId, groupId, ...notDeleted },
    });
    return count > 0;
  }

  async setPin({ groupId, messageId, pinnedById, now }: PinChange, tx: Transaction) {
    if (pinnedById) {
      await tx.groupMessage.updateMany({
        where: { groupId, pinned: true, id: { not: messageId } },
        data: { pinned: false, pinnedById: null, pinnedAt: null },
      });
    }
    const pinned = pinnedById !== null;
    return tx.groupMessage.update({
      where: { id: messageId },
      data: { pinned, pinnedById, pinnedAt: pinned ? now : null },
      select: pinSelect,
    });
  }
}
