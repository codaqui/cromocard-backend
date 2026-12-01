import { type GroupMuteState, type MutePeriod, mutedUntilFor, muteStateOf } from './group-mute';
import { GroupNotFoundError, NotGroupMemberError } from './groups.errors';
import type { GroupMembership, GroupsRepository, MemberRef } from './groups.repository';

export interface GroupsServiceDeps {
  repository: GroupsRepository;
  now: () => Date;
}

export class GroupsService {
  private readonly repository: GroupsRepository;
  private readonly now: () => Date;

  constructor({ repository, now }: GroupsServiceDeps) {
    this.repository = repository;
    this.now = now;
  }

  async muteState(member: MemberRef): Promise<GroupMuteState> {
    const { mutedUntil } = await this.requireMembership(member);
    return muteStateOf(mutedUntil, this.now());
  }

  async mute(member: MemberRef, period: MutePeriod): Promise<GroupMuteState> {
    await this.requireMembership(member);
    const now = this.now();
    const mutedUntil = mutedUntilFor(period, now);
    await this.repository.setMutedUntil(member, mutedUntil);
    return muteStateOf(mutedUntil, now);
  }

  async unmute(member: MemberRef): Promise<void> {
    await this.requireMembership(member);
    await this.repository.setMutedUntil(member, null);
  }

  notifiableMembers(groupId: string, userIds: string[]): Promise<string[]> {
    if (userIds.length === 0) return Promise.resolve([]);
    return this.repository.findUnmutedMemberIds(groupId, userIds, this.now());
  }

  clearOnRejoin(member: MemberRef): Promise<void> {
    return this.repository.setMutedUntil(member, null);
  }

  private async requireMembership(member: MemberRef): Promise<GroupMembership> {
    if (!(await this.repository.groupExists(member.groupId))) throw new GroupNotFoundError();
    const membership = await this.repository.findMembership(member);
    if (!membership) throw new NotGroupMemberError();
    return membership;
  }
}
