import type { Transaction, TransactionRunner } from '@/lib/transaction';
import { verifyPassword } from '@/lib/password';

import type { AccountDeletionRepository, DeletableAccount } from './account-deletion.repository';
import type { AdminAuditLog } from './admin-users.service';
import {
  ConfirmationRequiredError,
  CurrentPasswordIncorrectError,
  OrdersInProgressError,
  SoleGroupAdminError,
  UserNotFoundError,
} from './users.errors';
import { DELETE_CONFIRMATION_WORD, type DeleteMeInput } from './users.validator';

export interface AccountSessions {
  revokeAllSessions(userId: string, tx?: Transaction): Promise<void>;
}

export interface AccountDeletionServiceDeps {
  repository: AccountDeletionRepository;
  sessions: AccountSessions;
  auditLogService: Pick<AdminAuditLog, 'record'>;
  runInTransaction: TransactionRunner;
}

const USER_ENTITY = 'user';
const SELF_DELETED_ACTION = 'USER_SELF_DELETED';

export class AccountDeletionService {
  constructor(private readonly deps: AccountDeletionServiceDeps) {}

  async deleteOwnAccount(userId: string, input: DeleteMeInput): Promise<void> {
    const { repository, sessions, auditLogService, runInTransaction } = this.deps;
    const account = await repository.findAccount(userId);
    if (!account) throw new UserNotFoundError();

    await assertConfirmed(account, input);
    await this.assertNothingPending(userId);

    await runInTransaction(async (tx) => {
      await repository.deleteAccount(userId, tx);
      await auditLogService.record(
        {
          adminId: userId,
          action: SELF_DELETED_ACTION,
          entityType: USER_ENTITY,
          entityId: userId,
        },
        tx,
      );
      await sessions.revokeAllSessions(userId, tx);
    });
  }

  private async assertNothingPending(userId: string): Promise<void> {
    const { repository } = this.deps;
    if (await repository.hasOrdersInProgress(userId)) throw new OrdersInProgressError();

    const groups = await repository.findGroupsWhereSoleAdmin(userId);
    if (groups.length > 0) throw new SoleGroupAdminError(groups);
  }
}

async function assertConfirmed(
  { passwordHash }: DeletableAccount,
  { password, confirmation }: DeleteMeInput,
): Promise<void> {
  if (passwordHash) return assertCurrentPassword(passwordHash, password);
  if (confirmation !== DELETE_CONFIRMATION_WORD) throw new ConfirmationRequiredError();
}

async function assertCurrentPassword(passwordHash: string, password?: string): Promise<void> {
  if (!password) throw new ConfirmationRequiredError();
  if (!(await verifyPassword(passwordHash, password))) throw new CurrentPasswordIncorrectError();
}
