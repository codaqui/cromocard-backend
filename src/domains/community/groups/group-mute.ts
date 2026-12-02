export const MUTE_PERIODS = ['ONE_HOUR', 'EIGHT_HOURS', 'ONE_WEEK', 'UNTIL_REACTIVATED'] as const;
export type MutePeriod = (typeof MUTE_PERIODS)[number];

export const MUTED_UNTIL_REACTIVATED = new Date('9999-12-31T23:59:59.000Z');

const HOUR_MS = 60 * 60 * 1000;

const DURATION_MS: Record<Exclude<MutePeriod, 'UNTIL_REACTIVATED'>, number> = {
  ONE_HOUR: HOUR_MS,
  EIGHT_HOURS: 8 * HOUR_MS,
  ONE_WEEK: 7 * 24 * HOUR_MS,
};

export interface GroupMuteState {
  mutedUntil: string | null;
  untilReactivated: boolean;
}

export function mutedUntilFor(period: MutePeriod, now: Date): Date {
  if (period === 'UNTIL_REACTIVATED') return MUTED_UNTIL_REACTIVATED;
  return new Date(now.getTime() + DURATION_MS[period]);
}

export function isMuted(mutedUntil: Date | null, now: Date): mutedUntil is Date {
  return mutedUntil !== null && mutedUntil.getTime() > now.getTime();
}

export function muteStateOf(mutedUntil: Date | null, now: Date): GroupMuteState {
  if (!isMuted(mutedUntil, now)) return { mutedUntil: null, untilReactivated: false };
  return {
    mutedUntil: mutedUntil.toISOString(),
    untilReactivated: mutedUntil.getTime() === MUTED_UNTIL_REACTIVATED.getTime(),
  };
}
