import { type GroupMuteState, type MutePeriod, mutedUntilFor, muteStateOf } from './group-mute';
import type { GroupMuteRepository, MuteMembership } from './group-mute.repository';
import { GroupNotFoundError, NotGroupMemberError } from './groups.errors';
import type { MembershipRef, VisibleGroup } from './groups.types';

export interface VisibleGroupFinder {
  findVisible(groupId: string): Promise<VisibleGroup | null>;
}

export interface GroupMuteServiceDeps {
  groups: VisibleGroupFinder;
  repository: GroupMuteRepository;
  now: () => Date;
}

export class GroupMuteService {
  constructor(private readonly deps: GroupMuteServiceDeps) {}

  async muteState(member: MembershipRef): Promise<GroupMuteState> {
    const { mutedUntil } = await this.requireMembership(member);
    return muteStateOf(mutedUntil, this.deps.now());
  }

  async mute(member: MembershipRef, period: MutePeriod): Promise<GroupMuteState> {
    await this.requireMembership(member);
    const now = this.deps.now();
    const mutedUntil = mutedUntilFor(period, now);
    await this.saveMutedUntil(member, mutedUntil);
    return muteStateOf(mutedUntil, now);
  }

  async unmute(member: MembershipRef): Promise<void> {
    await this.requireMembership(member);
    await this.saveMutedUntil(member, null);
  }

  notifiableMembers(groupId: string, userIds: string[]): Promise<string[]> {
    return this.deps.repository.findUnmutedMemberIds(groupId, userIds, this.deps.now());
  }

  private async saveMutedUntil(member: MembershipRef, mutedUntil: Date | null): Promise<void> {
    const saved = await this.deps.repository.setMutedUntil(member, mutedUntil);
    if (!saved) throw new NotGroupMemberError();
  }

  private async requireMembership(member: MembershipRef): Promise<MuteMembership> {
    if (!(await this.deps.groups.findVisible(member.groupId))) throw new GroupNotFoundError();
    const membership = await this.deps.repository.findMembership(member);
    if (!membership) throw new NotGroupMemberError();
    return membership;
  }
}
