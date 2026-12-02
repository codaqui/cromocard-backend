import type { PrismaClient } from '@/generated/prisma/client';
import { notDeleted } from '@/shared/utils/soft-delete';

import type { MembershipRef } from './groups.types';

export interface MuteMembership {
  mutedUntil: Date | null;
}

export interface GroupMuteRepository {
  findMembership(ref: MembershipRef): Promise<MuteMembership | null>;
  setMutedUntil(ref: MembershipRef, mutedUntil: Date | null): Promise<boolean>;
  findUnmutedMemberIds(groupId: string, userIds: string[], now: Date): Promise<string[]>;
}

const activeMembership = ({ groupId, userId }: MembershipRef) => ({
  groupId,
  userId,
  ...notDeleted,
  group: notDeleted,
});

export class PrismaGroupMuteRepository implements GroupMuteRepository {
  constructor(private readonly prisma: PrismaClient) {}

  findMembership(ref: MembershipRef): Promise<MuteMembership | null> {
    return this.prisma.groupMember.findFirst({
      where: activeMembership(ref),
      select: { mutedUntil: true },
    });
  }

  async setMutedUntil(ref: MembershipRef, mutedUntil: Date | null): Promise<boolean> {
    const { count } = await this.prisma.groupMember.updateMany({
      where: activeMembership(ref),
      data: { mutedUntil },
    });
    return count > 0;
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
