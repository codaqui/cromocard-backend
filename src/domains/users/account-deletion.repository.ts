import type { PrismaClient } from '@/generated/prisma/client';
import { ListingStatus, MemberRole, OrderStatus, type UserRole } from '@/generated/prisma/enums';
import type { Transaction } from '@/lib/transaction';
import { notDeleted, softDeleteData } from '@/shared/utils/soft-delete';

/** Pago, enviado ou entregue sem a confirmação final: a exclusão espera (CCD052, L4 e L9). */
const ORDERS_IN_PROGRESS: OrderStatus[] = [
  OrderStatus.PAID,
  OrderStatus.SHIPPED,
  OrderStatus.DELIVERED,
];

/** Anúncios que ainda não foram encerrados (CCD052, L4 e L11). */
const OPEN_LISTINGS: ListingStatus[] = [ListingStatus.ACTIVE, ListingStatus.PAUSED];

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
        status: { in: ORDERS_IN_PROGRESS },
        OR: [{ buyerId: userId }, { sellerId: userId }],
      },
    });
    return count > 0;
  }

  /** Grupos em que a pessoa é a única admin e há outro membro ativo para receber a administração (L10). */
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
      where: { sellerId: userId, status: { in: OPEN_LISTINGS }, ...notDeleted },
      data: { status: ListingStatus.CLOSED },
    });
  }
}
