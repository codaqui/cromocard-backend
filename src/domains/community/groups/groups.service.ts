import type { Transaction, TransactionRunner } from '@/lib/transaction';
import { buildPaginationMeta, type Paginated } from '@/shared/utils/pagination';

import { groupJoinRequestNotification } from './group-join-request.notification';
import { AlreadyMemberError, GroupNotFoundError, JoinRequestPendingError } from './groups.errors';
import type { GroupsRepository } from './groups.repository';
import type {
  GroupCard,
  GroupDetail,
  GroupNotification,
  JoinResult,
  MembershipRef,
  VisibleGroup,
} from './groups.types';
import type { ListGroupsQuery } from './groups.validator';

export const ACTIVITY_WINDOW_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface GroupNotifier {
  notify(notification: GroupNotification, tx?: Transaction): Promise<void>;
}

export interface GroupsServiceDeps {
  repository: GroupsRepository;
  notifier: GroupNotifier;
  runInTransaction: TransactionRunner;
  now: () => Date;
}

export class GroupsService {
  constructor(private readonly deps: GroupsServiceDeps) {}

  async list(userId: string, query: ListGroupsQuery): Promise<Paginated<GroupCard>> {
    const activeSince = new Date(this.deps.now().getTime() - ACTIVITY_WINDOW_DAYS * DAY_MS);
    const { items, total } = await this.deps.repository.findPage({ ...query, userId, activeSince });
    return { items, meta: buildPaginationMeta(query, total) };
  }

  async detail(ref: MembershipRef): Promise<GroupDetail> {
    const group = await this.deps.repository.findDetail(ref);
    if (!group) throw new GroupNotFoundError();
    return group;
  }

  async join(ref: MembershipRef): Promise<JoinResult> {
    const group = await this.deps.repository.findVisible(ref.groupId);
    if (!group) throw new GroupNotFoundError();
    if (await this.deps.repository.findActiveRole(ref)) throw new AlreadyMemberError();
    if (group.accessType === 'OPEN') return this.enter(ref);
    return this.requestEntry(group, ref);
  }

  private async enter(ref: MembershipRef): Promise<JoinResult> {
    await this.deps.repository.upsertMember(ref);
    return { groupId: ref.groupId, result: 'MEMBER' };
  }

  private async requestEntry(group: VisibleGroup, ref: MembershipRef): Promise<JoinResult> {
    const request = await this.deps.runInTransaction(async (tx) => {
      await this.deps.repository.lockGroup(group.id, tx);
      if (await this.deps.repository.hasPendingRequest(ref, tx))
        throw new JoinRequestPendingError();
      const created = await this.deps.repository.createJoinRequest(ref, tx);
      await this.notifyAdmins(group, tx);
      return created;
    });
    return { groupId: group.id, result: 'PENDING', requestId: request.id };
  }

  private async notifyAdmins(group: VisibleGroup, tx: Transaction): Promise<void> {
    const adminIds = await this.deps.repository.findAdminIds(group.id, tx);
    for (const adminId of adminIds) {
      await this.deps.notifier.notify(groupJoinRequestNotification(group, adminId), tx);
    }
  }
}
