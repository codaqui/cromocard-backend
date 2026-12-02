import type { GroupAccess } from './group-access';
import { GroupNotFoundError } from './groups.errors';
import type { MembershipRef, VisibleGroup } from './groups.types';

export interface VisibleGroupReader {
  findVisible(groupId: string): Promise<VisibleGroup | null>;
}

export class GroupAdminGuard {
  constructor(
    private readonly groups: VisibleGroupReader,
    private readonly access: GroupAccess,
  ) {}

  async assertAdmin(ref: MembershipRef): Promise<VisibleGroup> {
    const group = await this.groups.findVisible(ref.groupId);
    if (!group) throw new GroupNotFoundError();
    await this.access.assertGroupAdmin(ref);
    return group;
  }
}
