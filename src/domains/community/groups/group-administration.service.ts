import type { MemberRole } from '@/generated/prisma/enums';
import type { Transaction, TransactionRunner } from '@/lib/transaction';
import {
  buildPaginationMeta,
  type Paginated,
  type PaginationQuery,
} from '@/shared/utils/pagination';

import type { GroupAdminGuard } from './group-admin-guard';
import type { GroupChatRooms } from './group-chat-rooms';
import {
  joinReviewNotification,
  memberRemovedNotification,
} from './group-administration.notification';
import type { GroupAdministrationRepository } from './group-administration.repository';
import type {
  JoinRequestView,
  MemberView,
  PendingRequest,
  PinnedMessage,
  ReviewDecision,
} from './group-administration.types';
import {
  CannotRemoveCreatorError,
  GroupMessageNotFoundError,
  JoinRequestAlreadyReviewedError,
  JoinRequestNotFoundError,
  LastGroupAdminError,
  MemberNotFoundError,
} from './groups.errors';
import type { GroupNotifier } from './groups.service';
import type { MembershipRef, VisibleGroup } from './groups.types';
import type { ListMembersQuery } from './groups.validator';

export interface GroupMembershipWriter {
  lockGroup(groupId: string, tx: Transaction): Promise<void>;
  upsertMember(ref: MembershipRef, tx?: Transaction): Promise<void>;
}

export interface GroupAdministrationServiceDeps {
  repository: GroupAdministrationRepository;
  memberships: GroupMembershipWriter;
  guard: GroupAdminGuard;
  rooms: Pick<GroupChatRooms, 'removeMember'>;
  notifier: GroupNotifier;
  runInTransaction: TransactionRunner;
  now: () => Date;
}

export interface MemberTarget {
  admin: MembershipRef;
  userId: string;
}

export class GroupAdministrationService {
  constructor(private readonly deps: GroupAdministrationServiceDeps) {}

  async listRequests(
    ref: MembershipRef,
    page: PaginationQuery,
  ): Promise<Paginated<JoinRequestView>> {
    await this.deps.guard.assertAdmin(ref);
    const { items, total } = await this.deps.repository.findPendingRequests(ref.groupId, page);
    return { items, meta: buildPaginationMeta(page, total) };
  }

  async review(ref: MembershipRef, requestId: string, decision: ReviewDecision) {
    const group = await this.deps.guard.assertAdmin(ref);
    return this.deps.runInTransaction(async (tx) => {
      const request = await this.pendingRequest(ref.groupId, requestId, tx);
      const review = { status: decision, reviewedById: ref.userId, now: this.deps.now() };
      const reviewed = await this.deps.repository.review(request, review, tx);
      if (decision === 'APPROVED') await this.admit(ref.groupId, request.userId, tx);
      await this.deps.notifier.notify(joinReviewNotification(group, request.userId, decision), tx);
      return reviewed;
    });
  }

  async listMembers(ref: MembershipRef, query: ListMembersQuery): Promise<Paginated<MemberView>> {
    await this.deps.guard.assertAdmin(ref);
    const { items, total } = await this.deps.repository.findMembers({
      ...query,
      groupId: ref.groupId,
    });
    return { items, meta: buildPaginationMeta(query, total) };
  }

  async changeRole(target: MemberTarget, role: MemberRole): Promise<MemberView> {
    await this.deps.guard.assertAdmin(target.admin);
    return this.deps.runInTransaction(async (tx) => {
      const member = await this.lockedMember(target, tx);
      if (member.role === role) return member;
      if (member.role === 'ADMIN') await this.assertAnotherAdmin(target.admin.groupId, tx);
      return this.deps.repository.changeRole(this.refOf(target), role, tx);
    });
  }

  async removeMember(target: MemberTarget): Promise<void> {
    const group = await this.deps.guard.assertAdmin(target.admin);
    await this.deps.runInTransaction(async (tx) => {
      const member = await this.lockedMember(target, tx);
      await this.assertRemovable(member, target.admin.groupId, tx);
      await this.deps.repository.removeMember(this.refOf(target), this.deps.now(), tx);
      await this.notifyRemoval(group, target.userId, tx);
    });
    this.deps.rooms.removeMember(target.admin.groupId, target.userId);
  }

  async leave(ref: MembershipRef): Promise<void> {
    const target = { admin: ref, userId: ref.userId };
    await this.deps.runInTransaction(async (tx) => {
      const member = await this.lockedMember(target, tx);
      if (member.role === 'ADMIN') await this.assertAnotherAdmin(ref.groupId, tx);
      await this.deps.repository.removeMember(ref, this.deps.now(), tx);
    });
    this.deps.rooms.removeMember(ref.groupId, ref.userId);
  }

  async setPin(ref: MembershipRef, messageId: string, pinned: boolean): Promise<PinnedMessage> {
    await this.deps.guard.assertAdmin(ref);
    if (!(await this.deps.repository.hasMessage(ref.groupId, messageId)))
      throw new GroupMessageNotFoundError();
    const change = {
      groupId: ref.groupId,
      messageId,
      pinnedById: pinned ? ref.userId : null,
      now: this.deps.now(),
    };
    return this.deps.runInTransaction((tx) => this.lockedPin(change, tx));
  }

  private async lockedPin(
    change: Parameters<GroupAdministrationRepository['setPin']>[0],
    tx: Transaction,
  ) {
    await this.deps.memberships.lockGroup(change.groupId, tx);
    return this.deps.repository.setPin(change, tx);
  }

  private async pendingRequest(
    groupId: string,
    requestId: string,
    tx: Transaction,
  ): Promise<PendingRequest> {
    await this.deps.memberships.lockGroup(groupId, tx);
    const request = await this.deps.repository.findRequest(groupId, requestId, tx);
    if (!request) throw new JoinRequestNotFoundError();
    if (request.status !== 'PENDING') throw new JoinRequestAlreadyReviewedError();
    return request;
  }

  private admit(groupId: string, userId: string, tx: Transaction) {
    return this.deps.memberships.upsertMember({ groupId, userId }, tx);
  }

  private refOf({ admin, userId }: MemberTarget): MembershipRef {
    return { groupId: admin.groupId, userId };
  }

  private async lockedMember(target: MemberTarget, tx: Transaction): Promise<MemberView> {
    await this.deps.memberships.lockGroup(target.admin.groupId, tx);
    const member = await this.deps.repository.findMember(this.refOf(target), tx);
    if (!member) throw new MemberNotFoundError();
    return member;
  }

  private async assertAnotherAdmin(groupId: string, tx: Transaction): Promise<void> {
    if ((await this.deps.repository.countAdmins(groupId, tx)) <= 1) throw new LastGroupAdminError();
  }

  private async assertRemovable(
    member: MemberView,
    groupId: string,
    tx: Transaction,
  ): Promise<void> {
    if (member.userId === (await this.deps.repository.findCreatorId(groupId, tx)))
      throw new CannotRemoveCreatorError();
    if (member.role === 'ADMIN') await this.assertAnotherAdmin(groupId, tx);
  }

  private notifyRemoval(group: VisibleGroup, userId: string, tx: Transaction) {
    return this.deps.notifier.notify(memberRemovedNotification(group, userId), tx);
  }
}
