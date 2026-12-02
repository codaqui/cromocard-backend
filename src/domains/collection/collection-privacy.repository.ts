import type { PrismaClient } from '@/generated/prisma/client';
import { notDeleted } from '@/shared/utils/soft-delete';

export interface CollectionPrivacyRepository {
  findIsPublic(userId: string): Promise<boolean | null>;
  saveIsPublic(userId: string, isPublic: boolean): Promise<boolean>;
}

export class PrismaCollectionPrivacyRepository implements CollectionPrivacyRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findIsPublic(userId: string): Promise<boolean | null> {
    const collection = await this.prisma.collection.findFirst({
      where: { userId, ...notDeleted },
      select: { isPublic: true },
    });
    return collection?.isPublic ?? null;
  }

  async saveIsPublic(userId: string, isPublic: boolean): Promise<boolean> {
    const saved = await this.prisma.collection.upsert({
      where: { userId },
      create: { userId, isPublic },
      update: { isPublic },
      select: { isPublic: true },
    });
    return saved.isPublic;
  }
}
