import type { PrismaClient } from '@/generated/prisma/client';
import { notDeleted } from '@/shared/utils/soft-delete';

export interface GroupMembership {
  mutedUntil: Date | null;
}

export interface MemberRef {
  groupId: string;
  userId: string;
}

export interface GroupsRepository {
  groupExists(groupId: string): Promise<boolean>;
  findMembership(member: MemberRef): Promise<GroupMembership | null>;
  setMutedUntil(member: MemberRef, mutedUntil: Date | null): Promise<void>;
  findUnmutedMemberIds(groupId: string, userIds: string[], now: Date): Promise<string[]>;
}

export class PrismaGroupsRepository implements GroupsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async groupExists(groupId: string): Promise<boolean> {
    const group = await this.prisma.group.findFirst({
      where: { id: groupId, ...notDeleted },
      select: { id: true },
    });
    return group !== null;
  }

  findMembership({ groupId, userId }: MemberRef): Promise<GroupMembership | null> {
    return this.prisma.groupMember.findFirst({
      where: { groupId, userId, ...notDeleted },
      select: { mutedUntil: true },
    });
  }

  async setMutedUntil({ groupId, userId }: MemberRef, mutedUntil: Date | null): Promise<void> {
    await this.prisma.groupMember.updateMany({
      where: { groupId, userId, ...notDeleted },
      data: { mutedUntil },
    });
  }

  async findUnmutedMemberIds(groupId: string, userIds: string[], now: Date): Promise<string[]> {
    const members = await this.prisma.groupMember.findMany({
      where: {
        groupId,
        userId: { in: userIds },
        ...notDeleted,
        OR: [{ mutedUntil: null }, { mutedUntil: { lte: now } }],
      },
      select: { userId: true },
    });
    return members.map(({ userId }) => userId);
  }
}
