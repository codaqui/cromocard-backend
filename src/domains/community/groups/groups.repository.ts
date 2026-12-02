import { Prisma, type PrismaClient } from '@/generated/prisma/client';
import { MemberRole, RequestStatus } from '@/generated/prisma/enums';
import type { Transaction } from '@/lib/transaction';
import { toSkipTake } from '@/shared/utils/pagination';
import { notDeleted } from '@/shared/utils/soft-delete';
import { escapeLikePattern } from '@/shared/utils/text-search';

import type {
  GroupCard,
  GroupDetail,
  GroupListCriteria,
  MembershipRef,
  VisibleGroup,
} from './groups.types';

export interface GroupsRepository {
  findPage(criteria: GroupListCriteria): Promise<{ items: GroupCard[]; total: number }>;
  findDetail(ref: MembershipRef): Promise<GroupDetail | null>;
  findVisible(groupId: string): Promise<VisibleGroup | null>;
  findActiveRole(ref: MembershipRef): Promise<MemberRole | null>;
  lockGroup(groupId: string, tx: Transaction): Promise<void>;
  hasPendingRequest(ref: MembershipRef, tx: Transaction): Promise<boolean>;
  upsertMember(ref: MembershipRef, tx?: Transaction): Promise<void>;
  createJoinRequest(ref: MembershipRef, tx: Transaction): Promise<{ id: string }>;
  findAdminIds(groupId: string, tx: Transaction): Promise<string[]>;
}

const visibleGroupWhere = (groupId: string): Prisma.GroupWhereInput => ({
  id: groupId,
  ...notDeleted,
  status: { not: 'SUSPENDED' },
});

const cardSelect = (userId: string) =>
  ({
    id: true,
    name: true,
    description: true,
    coverImageUrl: true,
    accessType: true,
    _count: { select: { members: { where: notDeleted } } },
    members: { where: { userId, ...notDeleted }, select: { role: true } },
    joinRequests: {
      where: { userId, status: RequestStatus.PENDING, ...notDeleted },
      select: { status: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 1,
    },
  }) satisfies Prisma.GroupSelect;

type CardRow = Prisma.GroupGetPayload<{ select: ReturnType<typeof cardSelect> }>;

const toGroupCard = ({ _count, members, joinRequests, ...group }: CardRow): GroupCard => ({
  ...group,
  memberCount: _count.members,
  myRole: members[0]?.role ?? null,
  myJoinRequest: joinRequests[0] ?? null,
});

function tabCondition({ tab, userId }: GroupListCriteria): Prisma.Sql {
  const member = Prisma.sql`SELECT 1 FROM group_members m WHERE m.group_id = g.id
    AND m.user_id = ${userId}::uuid AND m.deleted_at IS NULL`;
  if (tab === 'ADMIN') return Prisma.sql`EXISTS (${member} AND m.role = 'ADMIN')`;
  if (tab === 'ALL') return Prisma.sql`TRUE`;
  return Prisma.sql`(EXISTS (${member}) OR EXISTS (SELECT 1 FROM group_join_requests r
    WHERE r.group_id = g.id AND r.user_id = ${userId}::uuid AND r.status = 'PENDING'
    AND r.deleted_at IS NULL))`;
}

function searchCondition(search?: string): Prisma.Sql {
  if (!search) return Prisma.sql`TRUE`;
  const pattern = `%${escapeLikePattern(search)}%`;
  return Prisma.sql`(g.name ILIKE ${pattern} OR g.description ILIKE ${pattern})`;
}

const whereClause = (criteria: GroupListCriteria) =>
  Prisma.sql`WHERE g.deleted_at IS NULL AND g.status <> 'SUSPENDED'
    AND ${searchCondition(criteria.search)} AND ${tabCondition(criteria)}`;

function orderClause({ sort, activeSince }: GroupListCriteria): Prisma.Sql {
  if (sort === 'NAME') return Prisma.sql`ORDER BY g.name ASC, g.id ASC`;
  return Prisma.sql`ORDER BY (SELECT count(*) FROM group_messages gm WHERE gm.group_id = g.id
    AND gm.deleted_at IS NULL AND gm.created_at >= ${activeSince}) DESC, g.name ASC, g.id ASC`;
}

const byIdOrder = (ids: string[]) => (a: { id: string }, b: { id: string }) =>
  ids.indexOf(a.id) - ids.indexOf(b.id);

export class PrismaGroupsRepository implements GroupsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findPage(criteria: GroupListCriteria) {
    const { skip, take } = toSkipTake(criteria);
    const where = whereClause(criteria);
    const [idRows, countRows] = await Promise.all([
      this.prisma.$queryRaw<{ id: string }[]>`SELECT g.id FROM groups g ${where}
        ${orderClause(criteria)} LIMIT ${take} OFFSET ${skip}`,
      this.prisma.$queryRaw<[{ total: number }]>`SELECT count(*)::int AS total
        FROM groups g ${where}`,
    ]);
    const ids = idRows.map(({ id }) => id);
    const rows = await this.prisma.group.findMany({
      where: { id: { in: ids }, ...notDeleted },
      select: cardSelect(criteria.userId),
    });
    return { items: rows.sort(byIdOrder(ids)).map(toGroupCard), total: countRows[0].total };
  }

  async findDetail({ groupId, userId }: MembershipRef): Promise<GroupDetail | null> {
    const row = await this.prisma.group.findFirst({
      where: visibleGroupWhere(groupId),
      select: { ...cardSelect(userId), createdAt: true },
    });
    if (!row) return null;
    const admins = await this.prisma.groupMember.findMany({
      where: { groupId, role: MemberRole.ADMIN, ...notDeleted },
      select: { user: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return {
      ...toGroupCard(row),
      createdAt: row.createdAt,
      admins: admins.map(({ user }) => user),
    };
  }

  findVisible(groupId: string) {
    return this.prisma.group.findFirst({
      where: visibleGroupWhere(groupId),
      select: { id: true, name: true, accessType: true },
    });
  }

  async findActiveRole({ groupId, userId }: MembershipRef) {
    const member = await this.prisma.groupMember.findFirst({
      where: { groupId, userId, ...notDeleted, group: notDeleted },
      select: { role: true },
    });
    return member?.role ?? null;
  }

  async lockGroup(groupId: string, tx: Transaction) {
    await tx.$queryRaw`SELECT id FROM groups WHERE id = ${groupId}::uuid FOR UPDATE`;
  }

  async hasPendingRequest({ groupId, userId }: MembershipRef, tx: Transaction) {
    const pending = await tx.groupJoinRequest.count({
      where: { groupId, userId, status: RequestStatus.PENDING, ...notDeleted },
    });
    return pending > 0;
  }

  async upsertMember({ groupId, userId }: MembershipRef, tx?: Transaction) {
    await (tx ?? this.prisma).groupMember.upsert({
      where: { groupId_userId: { groupId, userId } },
      create: { groupId, userId },
      update: { deletedAt: null, role: MemberRole.MEMBER, mutedUntil: null },
    });
  }

  createJoinRequest({ groupId, userId }: MembershipRef, tx: Transaction) {
    return tx.groupJoinRequest.create({ data: { groupId, userId }, select: { id: true } });
  }

  async findAdminIds(groupId: string, tx: Transaction) {
    const admins = await tx.groupMember.findMany({
      where: { groupId, role: MemberRole.ADMIN, ...notDeleted },
      select: { userId: true },
    });
    return admins.map(({ userId }) => userId);
  }
}
