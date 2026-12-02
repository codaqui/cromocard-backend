import type { GroupAccess } from '@/domains/community/groups/group-access';
import { GroupMessageNotFoundError } from '@/domains/community/groups/groups.errors';
import type { GroupNotifier } from '@/domains/community/groups/groups.service';
import type { GroupNotification, MembershipRef } from '@/domains/community/groups/groups.types';
import type { Transaction, TransactionRunner } from '@/lib/transaction';

import { AlreadyReportedError, CannotReportOwnMessageError } from './group-message-reports.errors';
import type {
  GroupMessageReportsRepository,
  ReportedMessage,
} from './group-message-reports.repository';
import type { GroupMessageReportInput } from './group-message-reports.validator';
export interface GroupMessageReportsServiceDeps {
  repository: GroupMessageReportsRepository;
  access: GroupAccess;
  notifier: GroupNotifier;
  runInTransaction: TransactionRunner;
}

export interface CreatedGroupMessageReport {
  id: string;
  status: 'PENDING';
}

export function messageReportedNotification(
  message: ReportedMessage,
  adminId: string,
): GroupNotification {
  return {
    userId: adminId,
    type: 'GROUP_MESSAGE_REPORTED',
    title: 'Mensagem denunciada',
    message: `Uma mensagem do grupo ${message.group.name} foi denunciada e foi para a moderação.`,
    referenceLink: `/comunidades/${message.group.id}`,
  };
}

export class GroupMessageReportsService {
  constructor(private readonly deps: GroupMessageReportsServiceDeps) {}

  async report(
    ref: MembershipRef,
    messageId: string,
    input: GroupMessageReportInput,
  ): Promise<CreatedGroupMessageReport> {
    const message = await this.reportableMessage(ref, messageId);
    const id = await this.deps.runInTransaction(async (tx) => {
      await this.deps.repository.lockMessage(messageId, tx);
      if (await this.deps.repository.hasReported(ref.userId, messageId, tx))
        throw new AlreadyReportedError();
      const created = await this.deps.repository.create(
        { ...input, reporterId: ref.userId, messageId },
        tx,
      );
      await this.notifyAdmins(message, tx);
      return created;
    });
    return { id, status: 'PENDING' };
  }

  private async reportableMessage(ref: MembershipRef, messageId: string): Promise<ReportedMessage> {
    await this.deps.access.assertMember(ref);
    const message = await this.deps.repository.findMessage(ref.groupId, messageId);
    if (!message) throw new GroupMessageNotFoundError();
    if (message.authorId === ref.userId) throw new CannotReportOwnMessageError();
    return message;
  }

  private async notifyAdmins(message: ReportedMessage, tx: Transaction): Promise<void> {
    for (const adminId of await this.deps.repository.findAdminIds(message.group.id, tx)) {
      await this.deps.notifier.notify(messageReportedNotification(message, adminId), tx);
    }
  }
}
