import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { hashPassword } from '@/lib/password';
import type { Transaction } from '@/lib/transaction';

import type { AccountDeletionRepository, DeletableAccount } from './account-deletion.repository';
import { AccountDeletionService } from './account-deletion.service';
import {
  ConfirmationRequiredError,
  CurrentPasswordIncorrectError,
  OrdersInProgressError,
  SoleGroupAdminError,
  UserNotFoundError,
} from './users.errors';

const PASSWORD = 'Senha@Forte1';
const TX = { tx: true } as unknown as Transaction;

class InMemoryAccountDeletionRepository implements AccountDeletionRepository {
  account: DeletableAccount | null = null;
  ordersInProgress = false;
  soleAdminGroups: string[] = [];
  deleted: { userId: string; tx: Transaction }[] = [];

  findAccount(): Promise<DeletableAccount | null> {
    return Promise.resolve(this.account);
  }

  hasOrdersInProgress(): Promise<boolean> {
    return Promise.resolve(this.ordersInProgress);
  }

  findGroupsWhereSoleAdmin(): Promise<string[]> {
    return Promise.resolve(this.soleAdminGroups);
  }

  deleteAccount(userId: string, tx: Transaction): Promise<void> {
    this.deleted.push({ userId, tx });
    return Promise.resolve();
  }
}

describe('AccountDeletionService (CCD052)', () => {
  let passwordHash: string;
  let repository: InMemoryAccountDeletionRepository;
  let revoked: { id: string; tx?: Transaction }[];
  let audited: { entry: Record<string, unknown>; tx?: Transaction }[];
  let service: AccountDeletionService;
  const userId = crypto.randomUUID();

  beforeAll(async () => {
    passwordHash = await hashPassword(PASSWORD);
  });

  beforeEach(() => {
    repository = new InMemoryAccountDeletionRepository();
    repository.account = { id: userId, role: 'CUSTOMER', passwordHash };
    revoked = [];
    audited = [];
    service = new AccountDeletionService({
      repository,
      sessions: {
        revokeAllSessions: (id, tx) => {
          revoked.push({ id, tx });
          return Promise.resolve();
        },
      },
      auditLogService: {
        record: (entry, tx) => {
          audited.push({ entry, tx });
          return Promise.resolve({});
        },
      },
      runInTransaction: (work) => work(TX),
    });
  });

  function expectNothingDeleted() {
    expect(repository.deleted).toEqual([]);
    expect(revoked).toEqual([]);
    expect(audited).toEqual([]);
  }

  it('CA1: com a senha atual, exclui na transação, audita e revoga todas as sessões', async () => {
    await service.deleteOwnAccount(userId, { password: PASSWORD });

    expect(repository.deleted).toEqual([{ userId, tx: TX }]);
    expect(audited).toEqual([
      {
        entry: {
          adminId: userId,
          action: 'USER_SELF_DELETED',
          entityType: 'user',
          entityId: userId,
        },
        tx: TX,
      },
    ]);
    expect(revoked).toEqual([{ id: userId, tx: TX }]);
  });

  it('L2: a conta sem senha (Google) confirma digitando EXCLUIR', async () => {
    repository.account = { id: userId, role: 'SELLER', passwordHash: null };

    await service.deleteOwnAccount(userId, { confirmation: 'EXCLUIR' });

    expect(repository.deleted).toHaveLength(1);
  });

  it('CA3: a conta sem senha recusa um texto diferente de EXCLUIR', async () => {
    repository.account = { id: userId, role: 'CUSTOMER', passwordHash: null };

    await expect(service.deleteOwnAccount(userId, { confirmation: 'excluir' })).rejects.toThrow(
      ConfirmationRequiredError,
    );
    expectNothingDeleted();
  });

  it('CA3: a conta com senha não aceita EXCLUIR no lugar da senha', async () => {
    await expect(service.deleteOwnAccount(userId, { confirmation: 'EXCLUIR' })).rejects.toThrow(
      ConfirmationRequiredError,
    );
    expectNothingDeleted();
  });

  it('CA3: senha errada responde 422 CURRENT_PASSWORD_INCORRECT', async () => {
    await expect(
      service.deleteOwnAccount(userId, { password: 'Senha@Errada1' }),
    ).rejects.toMatchObject({ statusCode: 422, code: 'CURRENT_PASSWORD_INCORRECT' });
    await expect(service.deleteOwnAccount(userId, { password: 'x' })).rejects.toBeInstanceOf(
      CurrentPasswordIncorrectError,
    );
    expectNothingDeleted();
  });

  it('L4: pedido em andamento bloqueia a exclusão', async () => {
    repository.ordersInProgress = true;

    await expect(service.deleteOwnAccount(userId, { password: PASSWORD })).rejects.toThrow(
      OrdersInProgressError,
    );
    expectNothingDeleted();
  });

  it('L4: único admin de grupo precisa passar a administração antes, com os nomes dos grupos', async () => {
    repository.soleAdminGroups = ['Copa 2026', 'Pokémon RJ'];

    const error = await service
      .deleteOwnAccount(userId, { password: PASSWORD })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(SoleGroupAdminError);
    expect(error).toMatchObject({ code: 'SOLE_GROUP_ADMIN', statusCode: 422 });
    expect((error as Error).message).toContain('Copa 2026, Pokémon RJ');
    expectNothingDeleted();
  });

  it('conta inexistente ou já excluída responde USER_NOT_FOUND', async () => {
    repository.account = null;

    await expect(service.deleteOwnAccount(userId, { password: PASSWORD })).rejects.toThrow(
      UserNotFoundError,
    );
  });
});
