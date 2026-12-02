import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import type { Transaction } from '@/lib/transaction';
import { userProfileSelect } from '@/domains/users/users.select';
import { notDeleted } from '@/shared/utils/soft-delete';

import type { UpdateMeInput } from './profile.validator';

const myProfileSelect = {
  ...userProfileSelect,
  profile: { select: { bio: true, avatarUrl: true, deletedAt: true } },
} satisfies Prisma.UserSelect;

type StoredProfile = Prisma.UserGetPayload<{ select: typeof myProfileSelect }>;

export interface ProfileDetails {
  bio: string | null;
  avatarUrl: string | null;
}

export type MyProfile = Omit<StoredProfile, 'profile'> & { profile: ProfileDetails };

type ProfileFields = Partial<ProfileDetails>;

export interface ProfileRepository {
  findMe(userId: string): Promise<MyProfile | null>;
  updateMe(userId: string, input: UpdateMeInput): Promise<MyProfile>;
  setAvatarUrl(userId: string, avatarUrl: string | null): Promise<MyProfile>;
}

const EMPTY_PROFILE: ProfileDetails = { bio: null, avatarUrl: null };

function withProfile({ profile, ...user }: StoredProfile): MyProfile {
  if (!profile || profile.deletedAt) return { ...user, profile: EMPTY_PROFILE };
  const { bio, avatarUrl } = profile;
  return { ...user, profile: { bio, avatarUrl } };
}

function upsertProfile(tx: Transaction, userId: string, fields: ProfileFields) {
  return tx.profile.upsert({
    where: { userId },
    create: { userId, ...fields },
    update: { ...fields, deletedAt: null },
  });
}

export class PrismaProfileRepository implements ProfileRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findMe(userId: string): Promise<MyProfile | null> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, ...notDeleted },
      select: myProfileSelect,
    });
    return user && withProfile(user);
  }

  updateMe(userId: string, { bio, ...account }: UpdateMeInput): Promise<MyProfile> {
    const profileFields = bio === undefined ? undefined : { bio };
    return this.save(userId, account, profileFields);
  }

  setAvatarUrl(userId: string, avatarUrl: string | null): Promise<MyProfile> {
    return this.save(userId, {}, { avatarUrl });
  }

  private async save(
    userId: string,
    account: Prisma.UserUpdateInput,
    profileFields: ProfileFields | undefined,
  ): Promise<MyProfile> {
    const user = await this.prisma.$transaction(async (tx) => {
      if (profileFields) await upsertProfile(tx, userId, profileFields);
      return tx.user.update({ where: { id: userId }, data: account, select: myProfileSelect });
    });
    return withProfile(user);
  }
}
