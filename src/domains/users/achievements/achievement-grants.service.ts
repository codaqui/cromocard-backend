import type {
  AchievementGrantsRepository,
  GrantableAchievement,
} from './achievement-grants.repository';
import { criterionOf } from './achievements.criteria';

export type Clock = () => Date;

export class AchievementGrantsService {
  constructor(
    private readonly repository: AchievementGrantsRepository,
    private readonly now: Clock = () => new Date(),
  ) {}

  async grantEarned(): Promise<number> {
    const now = this.now();
    const achievements = await this.repository.listActive();
    let granted = 0;
    for (const achievement of achievements) {
      granted += await this.grantOne(achievement, now);
    }
    return granted;
  }

  private async grantOne({ id, name }: GrantableAchievement, now: Date): Promise<number> {
    const criterion = criterionOf(name);
    if (!criterion) return 0;
    const userIds = await this.repository.findEligibleUserIds(criterion, id, now);
    if (userIds.length === 0) return 0;
    return this.repository.grant(id, userIds);
  }
}
