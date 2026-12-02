import type { GroupAdminGuard } from './group-admin-guard';
import type { GroupChatRooms } from './group-chat-rooms';
import type { GroupManagementRepository } from './group-management.repository';
import type { ManagedGroup } from './group-management.types';
import type { MembershipRef } from './groups.types';
import type { CreateGroupInput, UpdateGroupInput } from './groups.validator';

export interface GroupManagementServiceDeps {
  repository: GroupManagementRepository;
  guard: GroupAdminGuard;
  rooms: Pick<GroupChatRooms, 'close'>;
  now: () => Date;
}

export class GroupManagementService {
  constructor(private readonly deps: GroupManagementServiceDeps) {}

  create(creatorId: string, input: CreateGroupInput): Promise<ManagedGroup> {
    return this.deps.repository.create(input, creatorId);
  }

  async update(ref: MembershipRef, changes: UpdateGroupInput): Promise<ManagedGroup> {
    await this.deps.guard.assertAdmin(ref);
    return this.deps.repository.update(ref.groupId, changes);
  }

  async remove(ref: MembershipRef): Promise<void> {
    await this.deps.guard.assertAdmin(ref);
    await this.deps.repository.softDelete(ref.groupId, this.deps.now());
    this.deps.rooms.close(ref.groupId);
  }
}
