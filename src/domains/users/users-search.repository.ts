import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import { OrderStatus, UserRole, UserStatus } from '@/generated/prisma/enums';
import { type PaginationQuery, toSkipTake } from '@/shared/utils/pagination';
import { notDeleted } from '@/shared/utils/soft-delete';
import { containsInsensitive } from '@/shared/utils/text-search';

const userResultSelect = {
  id: true,
  username: true,
  role: true,
  profile: { select: { avatarUrl: true, deletedAt: true } },
  _count: { select: { sales: { where: { ...notDeleted, status: OrderStatus.COMPLETED } } } },
} satisfies Prisma.UserSelect;

export type UserSearchRecord = Prisma.UserGetPayload<{ select: typeof userResultSelect }>;

export interface UserSearchCriteria extends PaginationQuery {
  q: string;
}

export interface UsersSearchRepository {
  findPage(criteria: UserSearchCriteria): Promise<{ items: UserSearchRecord[]; total: number }>;
}

const searchableUserWhere = (q: string): Prisma.UserWhereInput => ({
  ...notDeleted,
  status: UserStatus.ACTIVE,
  role: { in: [UserRole.CUSTOMER, UserRole.SELLER] },
  username: containsInsensitive(q),
});

export class PrismaUsersSearchRepository implements UsersSearchRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findPage(criteria: UserSearchCriteria) {
    const where = searchableUserWhere(criteria.q);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        select: userResultSelect,
        orderBy: [{ username: 'asc' }, { id: 'asc' }],
        ...toSkipTake(criteria),
      }),
      this.prisma.user.count({ where }),
    ]);
    return { items, total };
  }
}
