import type { PrismaClient } from '@/generated/prisma/client';

export interface SellerProfileRecord {
  name: string;
  username: string | null;
  tradeName: string | null;
  isVerified: boolean;
  bio: string | null;
  avatarUrl: string | null;
}

export interface ProfileChanges {
  bio?: string | null;
  avatarUrl?: string | null;
}

export interface SellerProfileChanges extends ProfileChanges {
  tradeName?: string;
}

export interface SellerProfileRepository {
  find(userId: string): Promise<SellerProfileRecord | null>;
  update(userId: string, changes: SellerProfileChanges): Promise<void>;
}

const notDeleted = { deletedAt: null };

const sellerProfileSelect = {
  name: true,
  username: true,
  profile: { select: { bio: true, avatarUrl: true, deletedAt: true } },
  sellerVerification: { select: { tradeName: true, deletedAt: true } },
} as const;

type Selected<T> = (T & { deletedAt: Date | null }) | null;

const alive = <T>(row: Selected<T>): T | null => (row && row.deletedAt === null ? row : null);

export class PrismaSellerProfileRepository implements SellerProfileRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async find(userId: string): Promise<SellerProfileRecord | null> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, ...notDeleted },
      select: sellerProfileSelect,
    });
    if (!user) return null;
    const profile = alive(user.profile);
    const verification = alive(user.sellerVerification);
    return {
      name: user.name,
      username: user.username,
      tradeName: verification?.tradeName ?? null,
      isVerified: verification !== null,
      bio: profile?.bio ?? null,
      avatarUrl: profile?.avatarUrl ?? null,
    };
  }

  async update(userId: string, { tradeName, ...profile }: SellerProfileChanges): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      if (tradeName !== undefined) {
        await tx.sellerVerification.update({
          where: { userId, ...notDeleted },
          data: { tradeName },
        });
      }
      await tx.profile.upsert({
        where: { userId },
        create: { userId, ...profile },
        update: { ...profile, deletedAt: null },
      });
    });
  }
}
