import { StripeAccountStatus, UserRole } from '@/generated/prisma/enums';

import { ProfileNotFoundError } from './public-profile.errors';
import type {
  PublicLocation,
  PublicProfileRecord,
  PublicProfileRepository,
} from './public-profile.repository';

export interface PublicProfile {
  id: string;
  username: string | null;
  location: PublicLocation | null;
  memberSince: string;
  isSeller: boolean;
  payoutVerified: boolean;
  completedSales: number;
  activeListings: number;
}

function toPublicProfile(record: PublicProfileRecord): PublicProfile {
  const { id, username, location, completedSales, activeListings } = record;
  const isSeller = record.role === UserRole.SELLER;
  return {
    id,
    username,
    location,
    memberSince: record.createdAt.toISOString(),
    isSeller,
    payoutVerified: isSeller && record.stripeAccountStatus === StripeAccountStatus.READY,
    completedSales,
    activeListings,
  };
}

export class PublicProfileService {
  constructor(private readonly repository: PublicProfileRepository) {}

  async get(userId: string): Promise<PublicProfile> {
    const record = await this.repository.findActiveUser(userId);
    if (!record) throw new ProfileNotFoundError();
    return toPublicProfile(record);
  }
}
