import { GroupStatus } from '@/generated/prisma/enums';

export type TargetAvailability = 'AVAILABLE' | 'NOT_FOUND' | 'NOT_MEMBER' | 'UNAVAILABLE';

export type TargetRefusal = Exclude<TargetAvailability, 'AVAILABLE'>;

export interface GroupAccess {
  status: GroupStatus;
  isMember: boolean;
}

export function availabilityOf(found: boolean): TargetAvailability {
  return found ? 'AVAILABLE' : 'NOT_FOUND';
}

export function groupAvailability(group: GroupAccess | null): TargetAvailability {
  if (!group) return 'NOT_FOUND';
  if (!group.isMember) return 'NOT_MEMBER';
  return group.status === GroupStatus.SUSPENDED ? 'UNAVAILABLE' : 'AVAILABLE';
}
