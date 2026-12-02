import type { PrismaClient } from '@/generated/prisma/client';
import { UserStatus } from '@/generated/prisma/enums';
import { notDeleted } from '@/shared/utils/soft-delete';

export interface AchievementRecord {
  id: string;
  name: string;
  description: string;
  iconUrl: string | null;
  criteria: string;
  obtainedAt: Date | null;
}

export interface AchievementsRepository {
  listFor(userId: string): Promise<AchievementRecord[]>;
  findFor(userId: string, achievementId: string): Promise<AchievementRecord | null>;
  isActiveProfile(userId: string): Promise<boolean>;
}

const selectFor = (userId: string) =>
  ({
    id: true,
    name: true,
    description: true,
    iconUrl: true,
    criteria: true,
    userAchievements: { where: { userId, ...notDeleted }, select: { createdAt: true } },
  }) as const;

interface AchievementRow {
  id: string;
  name: string;
  description: string;
  iconUrl: string | null;
  criteria: string;
  userAchievements: { createdAt: Date }[];
}

function toRecord({ userAchievements, ...achievement }: AchievementRow): AchievementRecord {
  return { ...achievement, obtainedAt: userAchievements[0]?.createdAt ?? null };
}

export class PrismaAchievementsRepository implements AchievementsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async listFor(userId: string): Promise<AchievementRecord[]> {
    const rows = await this.prisma.achievement.findMany({
      where: notDeleted,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: selectFor(userId),
    });
    return rows.map(toRecord);
  }

  async findFor(userId: string, achievementId: string): Promise<AchievementRecord | null> {
    const row = await this.prisma.achievement.findFirst({
      where: { id: achievementId, ...notDeleted },
      select: selectFor(userId),
    });
    return row ? toRecord(row) : null;
  }

  async isActiveProfile(userId: string): Promise<boolean> {
    const count = await this.prisma.user.count({
      where: { id: userId, status: UserStatus.ACTIVE, ...notDeleted },
    });
    return count > 0;
  }
}
