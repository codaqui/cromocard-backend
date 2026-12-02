import type { MemberRole } from '@/generated/prisma/enums';

import { NotGroupAdminError, NotGroupMemberError } from './groups.errors';
import type { MembershipRef } from './groups.types';

export interface MembershipReader {
  findActiveRole(ref: MembershipRef): Promise<MemberRole | null>;
}

export class GroupAccess {
  constructor(private readonly memberships: MembershipReader) {}

  async assertMember(ref: MembershipRef): Promise<MemberRole> {
    const role = await this.memberships.findActiveRole(ref);
    if (!role) throw new NotGroupMemberError();
    return role;
  }

  async assertGroupAdmin(ref: MembershipRef): Promise<void> {
    const role = await this.assertMember(ref);
    if (role !== 'ADMIN') throw new NotGroupAdminError();
  }
}
