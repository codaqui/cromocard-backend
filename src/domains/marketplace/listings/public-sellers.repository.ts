import { type Prisma, type PrismaClient } from '@/generated/prisma/client';
import { UserRole, UserStatus } from '@/generated/prisma/enums';
import { toSkipTake } from '@/shared/utils/pagination';
import { notDeleted } from '@/shared/utils/soft-delete';
import { containsInsensitive } from '@/shared/utils/text-search';

import { publicListingWhere } from './public-listings.repository';
import { primaryAddressSelect } from './seller-location';
import type { SearchSellersQuery } from './public-sellers.validator';

function sellersWhere(term: string): Prisma.UserWhereInput {
  return {
    ...notDeleted,
    role: UserRole.SELLER,
    status: UserStatus.ACTIVE,
    username: containsInsensitive(term),
    listings: { some: publicListingWhere },
  };
}

const publicSellerSelect = {
  id: true,
  username: true,
  profile: { select: { avatarUrl: true } },
  addresses: primaryAddressSelect,
  _count: { select: { listings: { where: publicListingWhere } } },
} satisfies Prisma.UserSelect;

export type PublicSellerRecord = Prisma.UserGetPayload<{ select: typeof publicSellerSelect }>;

export interface PublicSellersRepository {
  search(query: SearchSellersQuery): Promise<{ items: PublicSellerRecord[]; total: number }>;
}

export class PrismaPublicSellersRepository implements PublicSellersRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async search({ q, ...page }: SearchSellersQuery) {
    const where = sellersWhere(q);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        select: publicSellerSelect,
        orderBy: [{ username: 'asc' }, { id: 'asc' }],
        ...toSkipTake(page),
      }),
      this.prisma.user.count({ where }),
    ]);
    return { items, total };
  }
}
