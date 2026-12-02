export const AchievementCriterion = {
  FIRST_ALBUM: 'FIRST_ALBUM',
  COMPLETE_ALBUM: 'COMPLETE_ALBUM',
  HUNDRED_CARDS: 'HUNDRED_CARDS',
  FIRST_GROUP: 'FIRST_GROUP',
  VETERAN: 'VETERAN',
} as const;

export type AchievementCriterion = (typeof AchievementCriterion)[keyof typeof AchievementCriterion];

const CRITERION_BY_NAME: Record<string, AchievementCriterion> = {
  'Primeiro álbum': AchievementCriterion.FIRST_ALBUM,
  'Álbum completo': AchievementCriterion.COMPLETE_ALBUM,
  '100 cartas': AchievementCriterion.HUNDRED_CARDS,
  'Primeiro grupo': AchievementCriterion.FIRST_GROUP,
  Veterano: AchievementCriterion.VETERAN,
};

export const criterionOf = (name: string): AchievementCriterion | undefined =>
  CRITERION_BY_NAME[name];

export const HUNDRED_CARDS = 100;
export const COMPLETE_PROGRESS = 100;

export function oneYearBefore(now: Date): Date {
  const date = new Date(now);
  date.setUTCFullYear(date.getUTCFullYear() - 1);
  return date;
}
