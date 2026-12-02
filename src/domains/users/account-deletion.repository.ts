import type { PrismaClient } from '@/generated/prisma/client';
import { ListingStatus, MemberRole, OrderStatus, type UserRole } from '@/generated/prisma/enums';
import type { Transaction } from '@/lib/transaction';
import { notDeleted, softDeleteData } from '@/shared/utils/soft-delete';

const ORDER_STATUSES_BLOCKING_DELETION: OrderStatus[] = [
  OrderStatus.PAID,
  OrderStatus.SHIPPED,
  OrderStatus.DELIVERED,
];

const LISTING_STATUSES_CLOSED_ON_DELETION: ListingStatus[] = [
  ListingStatus.ACTIVE,
  ListingStatus.PAUSED,
];

export interface DeletableAccount {
  id: string;
  role: UserRole;
  passwordHash: string | null;
}

export interface AccountDeletionRepository {
  findAccount(userId: string): Promise<DeletableAccount | null>;
  hasOrdersInProgress(userId: string): Promise<boolean>;
  findGroupsWhereSoleAdmin(userId: string): Promise<string[]>;
  deleteAccount(userId: string, tx: Transaction): Promise<void>;
}

export class PrismaAccountDeletionRepository implements AccountDeletionRepository {
  constructor(private readonly prisma: PrismaClient) {}

  findAccount(userId: string): Promise<DeletableAccount | null> {
    return this.prisma.user.findFirst({
      where: { id: userId, ...notDeleted },
      select: { id: true, role: true, passwordHash: true },
    });
  }

  async hasOrdersInProgress(userId: string): Promise<boolean> {
    const count = await this.prisma.order.count({
      where: {
        ...notDeleted,
        status: { in: ORDER_STATUSES_BLOCKING_DELETION },
        OR: [{ buyerId: userId }, { sellerId: userId }],
      },
    });
    return count > 0;
  }

  async findGroupsWhereSoleAdmin(userId: string): Promise<string[]> {
    const otherActiveMember = { userId: { not: userId }, ...notDeleted, user: notDeleted };
    const groups = await this.prisma.group.findMany({
      where: {
        ...notDeleted,
        members: {
          some: { userId, role: MemberRole.ADMIN, ...notDeleted },
          none: { ...otherActiveMember, role: MemberRole.ADMIN },
        },
        AND: { members: { some: otherActiveMember } },
      },
      select: { name: true },
      orderBy: { name: 'asc' },
    });
    return groups.map(({ name }) => name);
  }

  async deleteAccount(userId: string, tx: Transaction): Promise<void> {
    await tx.user.update({ where: { id: userId }, data: softDeleteData() });
    await tx.listing.updateMany({
      where: {
        sellerId: userId,
        status: { in: LISTING_STATUSES_CLOSED_ON_DELETION },
        ...notDeleted,
      },
      data: { status: ListingStatus.CLOSED },
    });
  }
}
