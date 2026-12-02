import type { PrismaClient } from '@/generated/prisma/client';
import { MemberRole, ReportTargetType } from '@/generated/prisma/enums';
import type { Transaction } from '@/lib/transaction';
import { notDeleted } from '@/shared/utils/soft-delete';

import type { GroupMessageReportInput } from './group-message-reports.validator';

export interface ReportedMessage {
  id: string;
  authorId: string;
  group: { id: string; name: string };
}

export interface NewGroupMessageReport extends GroupMessageReportInput {
  reporterId: string;
  messageId: string;
}

export interface GroupMessageReportsRepository {
  findMessage(groupId: string, messageId: string): Promise<ReportedMessage | null>;
  lockMessage(messageId: string, tx: Transaction): Promise<void>;
  hasReported(reporterId: string, messageId: string, tx: Transaction): Promise<boolean>;
  create(report: NewGroupMessageReport, tx: Transaction): Promise<string>;
  findAdminIds(groupId: string, tx: Transaction): Promise<string[]>;
}

export class PrismaGroupMessageReportsRepository implements GroupMessageReportsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  findMessage(groupId: string, messageId: string) {
    return this.prisma.groupMessage.findFirst({
      where: { id: messageId, groupId, ...notDeleted },
      select: { id: true, authorId: true, group: { select: { id: true, name: true } } },
    });
  }

  async lockMessage(messageId: string, tx: Transaction) {
    await tx.$queryRaw`SELECT id FROM group_messages WHERE id = ${messageId}::uuid FOR UPDATE`;
  }

  async hasReported(reporterId: string, groupMessageId: string, tx: Transaction) {
    const count = await tx.report.count({ where: { reporterId, groupMessageId, ...notDeleted } });
    return count > 0;
  }

  async create(
    { reporterId, messageId, reason, description }: NewGroupMessageReport,
    tx: Transaction,
  ) {
    const report = await tx.report.create({
      data: {
        reporterId,
        targetType: ReportTargetType.GROUP_MESSAGE,
        groupMessageId: messageId,
        reason,
        description,
      },
      select: { id: true },
    });
    return report.id;
  }

  async findAdminIds(groupId: string, tx: Transaction) {
    const admins = await tx.groupMember.findMany({
      where: { groupId, role: MemberRole.ADMIN, ...notDeleted },
      select: { userId: true },
    });
    return admins.map(({ userId }) => userId);
  }
}
