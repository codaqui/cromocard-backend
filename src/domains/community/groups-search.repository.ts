import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import { GroupStatus } from '@/generated/prisma/enums';
import { type PaginationQuery, toSkipTake } from '@/shared/utils/pagination';
import { notDeleted } from '@/shared/utils/soft-delete';
import { containsInsensitive } from '@/shared/utils/text-search';

const groupResultSelect = {
  id: true,
  name: true,
  accessType: true,
  _count: { select: { members: { where: notDeleted } } },
} satisfies Prisma.GroupSelect;

export type GroupSearchRecord = Prisma.GroupGetPayload<{ select: typeof groupResultSelect }>;

export interface GroupSearchCriteria extends PaginationQuery {
  q: string;
}

export interface GroupsSearchRepository {
  findPage(criteria: GroupSearchCriteria): Promise<{ items: GroupSearchRecord[]; total: number }>;
}

const searchableGroupWhere = (q: string): Prisma.GroupWhereInput => ({
  ...notDeleted,
  status: { in: [GroupStatus.ACTIVE, GroupStatus.WARNED] },
  name: containsInsensitive(q),
});

export class PrismaGroupsSearchRepository implements GroupsSearchRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findPage(criteria: GroupSearchCriteria) {
    const where = searchableGroupWhere(criteria.q);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.group.findMany({
        where,
        select: groupResultSelect,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        ...toSkipTake(criteria),
      }),
      this.prisma.group.count({ where }),
    ]);
    return { items, total };
  }
}
