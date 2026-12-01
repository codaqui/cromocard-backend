import { publicListingWhere } from '@/domains/marketplace/listings/public-listings.module';
import type { PrismaClient } from '@/generated/prisma/client';
import {
  OrderStatus,
  type StripeAccountStatus,
  type UserRole,
  UserStatus,
} from '@/generated/prisma/enums';
import { notDeleted } from '@/shared/utils/soft-delete';

export interface PublicLocation {
  city: string;
  state: string;
}

export interface PublicProfileRecord {
  id: string;
  username: string | null;
  role: UserRole;
  stripeAccountStatus: StripeAccountStatus | null;
  createdAt: Date;
  location: PublicLocation | null;
  completedSales: number;
  activeListings: number;
}

export interface PublicProfileRepository {
  findActiveUser(userId: string): Promise<PublicProfileRecord | null>;
}

const publicUserSelect = {
  id: true,
  username: true,
  role: true,
  stripeAccountStatus: true,
  createdAt: true,
  addresses: {
    where: { isPrimary: true, ...notDeleted },
    select: { city: true, state: true },
    take: 1,
  },
} as const;

export class PrismaPublicProfileRepository implements PublicProfileRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findActiveUser(userId: string): Promise<PublicProfileRecord | null> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, status: UserStatus.ACTIVE, ...notDeleted },
      select: publicUserSelect,
    });
    if (!user) return null;
    const [completedSales, activeListings] = await this.countsOf(userId);
    const { addresses, ...fields } = user;
    return { ...fields, location: addresses[0] ?? null, completedSales, activeListings };
  }

  private countsOf(sellerId: string): Promise<[number, number]> {
    return Promise.all([
      this.prisma.order.count({
        where: { sellerId, status: OrderStatus.COMPLETED, ...notDeleted },
      }),
      this.prisma.listing.count({ where: { AND: [publicListingWhere, { sellerId }] } }),
    ]);
  }
}
