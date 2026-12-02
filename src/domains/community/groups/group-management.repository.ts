import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import { MemberRole } from '@/generated/prisma/enums';

import type { ManagedGroup } from './group-management.types';
import type { CreateGroupInput, UpdateGroupInput } from './groups.validator';

export interface GroupManagementRepository {
  create(input: CreateGroupInput, creatorId: string): Promise<ManagedGroup>;
  update(groupId: string, changes: UpdateGroupInput): Promise<ManagedGroup>;
  softDelete(groupId: string, now: Date): Promise<void>;
}

const managedGroupSelect = {
  id: true,
  name: true,
  description: true,
  coverImageUrl: true,
  accessType: true,
  status: true,
  createdAt: true,
} satisfies Prisma.GroupSelect;

export class PrismaGroupManagementRepository implements GroupManagementRepository {
  constructor(private readonly prisma: PrismaClient) {}

  create(input: CreateGroupInput, creatorId: string) {
    return this.prisma.group.create({
      data: {
        ...input,
        creatorId,
        members: { create: { userId: creatorId, role: MemberRole.ADMIN } },
      },
      select: managedGroupSelect,
    });
  }

  update(groupId: string, changes: UpdateGroupInput) {
    return this.prisma.group.update({
      where: { id: groupId },
      data: changes,
      select: managedGroupSelect,
    });
  }

  async softDelete(groupId: string, now: Date) {
    await this.prisma.group.update({ where: { id: groupId }, data: { deletedAt: now } });
  }
}
