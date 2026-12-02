import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import { CollectionCardStatus, UserStatus } from '@/generated/prisma/enums';
import { notDeleted } from '@/shared/utils/soft-delete';

import {
  type AchievementCriterion,
  COMPLETE_PROGRESS,
  HUNDRED_CARDS,
  oneYearBefore,
} from './achievements.criteria';

export interface GrantableAchievement {
  id: string;
  name: string;
}

export interface AchievementGrantsRepository {
  listActive(): Promise<GrantableAchievement[]>;
  findEligibleUserIds(
    criterion: AchievementCriterion,
    achievementId: string,
    now: Date,
  ): Promise<string[]>;
  grant(achievementId: string, userIds: string[]): Promise<number>;
}

const activeCollectionWith = (albums: Prisma.UserAlbumWhereInput): Prisma.UserWhereInput => ({
  collection: { is: { ...notDeleted, albums: { some: { ...notDeleted, ...albums } } } },
});

const activeAlbum: Prisma.UserAlbumWhereInput = { album: notDeleted };

export class PrismaAchievementGrantsRepository implements AchievementGrantsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  listActive(): Promise<GrantableAchievement[]> {
    return this.prisma.achievement.findMany({
      where: notDeleted,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, name: true },
    });
  }

  async findEligibleUserIds(
    criterion: AchievementCriterion,
    achievementId: string,
    now: Date,
  ): Promise<string[]> {
    const users = await this.prisma.user.findMany({
      where: {
        status: UserStatus.ACTIVE,
        ...notDeleted,
        achievements: { none: { achievementId } },
        AND: [await this.criterionWhere(criterion, now)],
      },
      select: { id: true },
    });
    return users.map(({ id }) => id);
  }

  async grant(achievementId: string, userIds: string[]): Promise<number> {
    const { count } = await this.prisma.userAchievement.createMany({
      data: userIds.map((userId) => ({ userId, achievementId })),
      skipDuplicates: true,
    });
    return count;
  }

  private async criterionWhere(
    criterion: AchievementCriterion,
    now: Date,
  ): Promise<Prisma.UserWhereInput> {
    const where: Record<AchievementCriterion, () => Promise<Prisma.UserWhereInput>> = {
      FIRST_ALBUM: () => Promise.resolve(activeCollectionWith(activeAlbum)),
      COMPLETE_ALBUM: () =>
        Promise.resolve(
          activeCollectionWith({ ...activeAlbum, progressPercentage: { gte: COMPLETE_PROGRESS } }),
        ),
      HUNDRED_CARDS: () => this.hundredCardsWhere(),
      FIRST_GROUP: () =>
        Promise.resolve({ groupMemberships: { some: { ...notDeleted, group: notDeleted } } }),
      VETERAN: () => Promise.resolve({ createdAt: { lte: oneYearBefore(now) } }),
    };
    return where[criterion]();
  }

  private async hundredCardsWhere(): Promise<Prisma.UserWhereInput> {
    const groups = await this.prisma.collectionCard.groupBy({
      by: ['collectionId'],
      where: {
        ...notDeleted,
        status: { in: [CollectionCardStatus.OWNED, CollectionCardStatus.DUPLICATE] },
        card: notDeleted,
        collection: notDeleted,
      },
      having: { collectionId: { _count: { gte: HUNDRED_CARDS } } },
    });
    return { collection: { is: { id: { in: groups.map(({ collectionId }) => collectionId) } } } };
  }
}
