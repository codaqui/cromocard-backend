import { describe, expect, it } from 'vitest';

import { GroupAccess } from '@/domains/community/groups/group-access';
import {
  GroupMessageNotFoundError,
  NotGroupMemberError,
} from '@/domains/community/groups/groups.errors';
import type { GroupNotification, MembershipRef } from '@/domains/community/groups/groups.types';
import type { MemberRole } from '@/generated/prisma/enums';
import type { Transaction, TransactionRunner } from '@/lib/transaction';

import { AlreadyReportedError, CannotReportOwnMessageError } from './group-message-reports.errors';
import type {
  GroupMessageReportsRepository,
  NewGroupMessageReport,
  ReportedMessage,
} from './group-message-reports.repository';
import { GroupMessageReportsService } from './group-message-reports.service';
import { groupMessageReportSchema } from './group-message-reports.validator';

const TX = {} as Transaction;
const GROUP = { id: 'group-1', name: 'Mestres Pokémon' };
const MESSAGE: ReportedMessage = { id: 'message-1', authorId: 'bruno', group: GROUP };
const ROLES: Partial<Record<string, MemberRole>> = {
  ana: 'MEMBER',
  bruno: 'MEMBER',
  carla: 'ADMIN',
  diego: 'ADMIN',
};
const SPAM = groupMessageReportSchema.parse({ reason: 'SPAM', description: 'Link repetido' });
const member = (userId: string): MembershipRef => ({ groupId: GROUP.id, userId });

class FakeReports implements GroupMessageReportsRepository {
  reports: NewGroupMessageReport[] = [];
  locked: string[] = [];

  findMessage(groupId: string, messageId: string) {
    const found = groupId === GROUP.id && messageId === MESSAGE.id;
    return Promise.resolve(found ? MESSAGE : null);
  }

  lockMessage(messageId: string) {
    this.locked.push(messageId);
    return Promise.resolve();
  }

  hasReported(reporterId: string, messageId: string) {
    return Promise.resolve(
      this.reports.some((r) => r.reporterId === reporterId && r.messageId === messageId),
    );
  }

  create(report: NewGroupMessageReport) {
    this.reports.push(report);
    return Promise.resolve(`report-${String(this.reports.length)}`);
  }
}

function setup() {
  const repository = new FakeReports();
  const notifications: GroupNotification[] = [];
  const access = new GroupAccess({
    findActiveRole: ({ userId }) => Promise.resolve(ROLES[userId] ?? null),
    findAdminIds: () => Promise.resolve(['carla', 'diego']),
  });
  const runInTransaction: TransactionRunner = (work) => work(TX);
  const notifier = {
    notify: (notification: GroupNotification) => {
      notifications.push(notification);
      return Promise.resolve();
    },
  };
  const service = new GroupMessageReportsService({
    repository,
    access,
    notifier,
    runInTransaction,
  });
  return { repository, notifications, service };
}

describe('GroupMessageReportsService', () => {
  it('CCD040 CA1: grava a denúncia pendente e avisa cada administrador sem dizer quem denunciou', async () => {
    const { repository, notifications, service } = setup();

    const report = await service.report(member('ana'), MESSAGE.id, SPAM);

    expect(report).toEqual({ id: 'report-1', status: 'PENDING' });
    expect(repository.reports).toEqual([
      { reason: 'SPAM', description: 'Link repetido', reporterId: 'ana', messageId: MESSAGE.id },
    ]);
    expect(repository.locked).toEqual([MESSAGE.id]);
    expect(notifications.map(({ userId, type }) => [userId, type])).toEqual([
      ['carla', 'GROUP_MESSAGE_REPORTED'],
      ['diego', 'GROUP_MESSAGE_REPORTED'],
    ]);
    expect(JSON.stringify(notifications)).not.toContain('ana');
  });

  it('CCD040 CA9: não denuncia a própria mensagem nem a mesma duas vezes; outro membro denuncia', async () => {
    const { repository, service } = setup();

    await expect(service.report(member('bruno'), MESSAGE.id, SPAM)).rejects.toThrow(
      CannotReportOwnMessageError,
    );
    await service.report(member('ana'), MESSAGE.id, SPAM);
    await expect(service.report(member('ana'), MESSAGE.id, SPAM)).rejects.toThrow(
      AlreadyReportedError,
    );
    await service.report(member('carla'), MESSAGE.id, SPAM);

    expect(repository.reports.map(({ reporterId }) => reporterId)).toEqual(['ana', 'carla']);
  });

  it('CCD040 CA6: quem não é membro não denuncia', async () => {
    const { repository, service } = setup();

    await expect(service.report(member('zeca'), MESSAGE.id, SPAM)).rejects.toThrow(
      NotGroupMemberError,
    );
    expect(repository.reports).toEqual([]);
  });

  it('CCD040: mensagem de outro grupo ou excluída responde GROUP_MESSAGE_NOT_FOUND', async () => {
    const { notifications, service } = setup();

    await expect(service.report(member('ana'), 'outra', SPAM)).rejects.toThrow(
      GroupMessageNotFoundError,
    );
    expect(notifications).toEqual([]);
  });
});
