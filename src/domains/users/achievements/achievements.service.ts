import { AchievementNotFoundError, ProfileNotFoundError } from './achievements.errors';
import type { AchievementRecord, AchievementsRepository } from './achievements.repository';

export interface Achievement {
  id: string;
  name: string;
  description: string;
  iconUrl: string | null;
  obtainedAt: string | null;
}

export interface AchievementDetail extends Achievement {
  criteria: string;
}

function toAchievement(record: AchievementRecord): Achievement {
  const { id, name, description, iconUrl, obtainedAt } = record;
  return { id, name, description, iconUrl, obtainedAt: obtainedAt?.toISOString() ?? null };
}

const toDetail = (record: AchievementRecord): AchievementDetail => ({
  ...toAchievement(record),
  criteria: record.criteria,
});

const isObtained = (record: AchievementRecord | null): record is AchievementRecord =>
  record?.obtainedAt != null;

export class AchievementsService {
  constructor(private readonly repository: AchievementsRepository) {}

  async listMine(userId: string): Promise<Achievement[]> {
    const records = await this.repository.listFor(userId);
    return records.map(toAchievement);
  }

  async getMine(userId: string, achievementId: string): Promise<AchievementDetail> {
    const record = await this.repository.findFor(userId, achievementId);
    if (!record) throw new AchievementNotFoundError();
    return toDetail(record);
  }

  async listPublic(userId: string): Promise<Achievement[]> {
    await this.assertActiveProfile(userId);
    const records = await this.repository.listFor(userId);
    return records.filter(isObtained).map(toAchievement);
  }

  async getPublic(userId: string, achievementId: string): Promise<AchievementDetail> {
    await this.assertActiveProfile(userId);
    const record = await this.repository.findFor(userId, achievementId);
    if (!isObtained(record)) throw new AchievementNotFoundError();
    return toDetail(record);
  }

  private async assertActiveProfile(userId: string): Promise<void> {
    if (!(await this.repository.isActiveProfile(userId))) throw new ProfileNotFoundError();
  }
}
