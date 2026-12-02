import { z } from '@/lib/zod';

export const achievementParamsSchema = z.object({
  achievementId: z.uuid(),
});

export const profileParamsSchema = z.object({
  userId: z.uuid(),
});

export const profileAchievementParamsSchema = profileParamsSchema.extend(
  achievementParamsSchema.shape,
);
