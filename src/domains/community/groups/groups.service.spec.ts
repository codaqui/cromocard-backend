import { describe, expect, it } from 'vitest';

import type { MemberRole } from '@/generated/prisma/enums';
import type { Transaction, TransactionRunner } from '@/lib/transaction';

import { GroupAccess } from './group-access';
import type { GroupsRepository } from './groups.repository';
import { GroupsService } from './groups.service';
import type {
  GroupCard,
  GroupDetail,
  GroupNotification,
  GroupListCriteria,
  MembershipRef,
  VisibleGroup,
} from './groups.types';
import { listGroupsQuerySchema } from './groups.validator';

const NOW = new Date('2026-12-01T12:00:00.000Z');
const TX = {} as Transaction;
const OPEN: VisibleGroup = { id: 'open', name: 'Trocas da Copa', accessType: 'OPEN' };
const CLOSED: VisibleGroup = { id: 'closed', name: 'Mestres Pokémon', accessType: 'CLOSED' };

interface MemberRow {
  groupId: string;
  userId: string;
  role: MemberRole;
  deleted: boolean;
}

const card = (id: string): GroupCard => ({
  id,
  name: id,
  description: null,
  coverImageUrl: null,
  accessType: 'OPEN',
  memberCount: 1,
  myRole: null,
  myJoinRequest: null,
});

class InMemoryGroups implements GroupsRepository {
  members: MemberRow[] = [];
  requests: MembershipRef[] = [];
  lockedGroups: string[] = [];
  criteria?: GroupListCriteria;
  detailRow: GroupDetail | null = null;

  constructor(private readonly groups: VisibleGroup[]) {}

  findPage(criteria: GroupListCriteria) {
    this.criteria = criteria;
    return Promise.resolve({ items: [card('a'), card('b')], total: 42 });
  }

  findDetail() {
    return Promise.resolve(this.detailRow);
  }

  findVisible(groupId: string) {
    return Promise.resolve(this.groups.find(({ id }) => id === groupId) ?? null);
  }

  findActiveRole(ref: MembershipRef) {
    return Promise.resolve(this.rowOf(ref)?.deleted === false ? this.rowOf(ref)!.role : null);
  }

  lockGroup(groupId: string) {
    this.lockedGroups.push(groupId);
    return Promise.resolve();
  }

  hasPendingRequest(ref: MembershipRef) {
    return Promise.resolve(
      this.requests.some((r) => r.groupId === ref.groupId && r.userId === ref.userId),
    );
  }

  upsertMember(ref: MembershipRef) {
    const row = this.rowOf(ref);
    if (row) Object.assign(row, { deleted: false, role: 'MEMBER' });
    else this.members.push({ ...ref, role: 'MEMBER', deleted: false });
    return Promise.resolve();
  }

  createJoinRequest(ref: MembershipRef) {
    this.requests.push(ref);
    return Promise.resolve({ id: `request-${this.requests.length}` });
  }

  findAdminIds(groupId: string) {
    const admins = this.members.filter((m) => m.groupId === groupId && m.role === 'ADMIN');
    return Promise.resolve(admins.map(({ userId }) => userId));
  }

  private rowOf({ groupId, userId }: MembershipRef) {
    return this.members.find((m) => m.groupId === groupId && m.userId === userId);
  }
}

function setup() {
  const repository = new InMemoryGroups([OPEN, CLOSED]);
  const sent: { notification: GroupNotification; tx?: Transaction }[] = [];
  const notifier = {
    notify: (notification: GroupNotification, tx?: Transaction) => {
      sent.push({ notification, tx });
      return Promise.resolve();
    },
  };
  const runInTransaction = ((work: (tx: Transaction) => Promise<unknown>) =>
    work(TX)) as TransactionRunner;
  const service = new GroupsService({ repository, notifier, runInTransaction, now: () => NOW });
  return { repository, sent, service };
}

describe('GroupsService.list', () => {
  it('CA1: repassa busca, aba e ordem e pagina com o total', async () => {
    const { repository, service } = setup();
    const query = listGroupsQuerySchema.parse({
      search: ' Pokémon ',
      tab: 'MINE',
      page: '2',
      pageSize: '20',
    });

    const page = await service.list('ana', query);

    expect(repository.criteria).toMatchObject({
      userId: 'ana',
      search: 'Pokémon',
      tab: 'MINE',
      sort: 'MOST_ACTIVE',
    });
    expect(page.items.map(({ id }) => id)).toEqual(['a', 'b']);
    expect(page.meta).toEqual({ page: 2, pageSize: 20, total: 42, totalPages: 3 });
  });

  it('L4: "Mais ativos" conta as mensagens dos últimos 7 dias', async () => {
    const { repository, service } = setup();
    await service.list('ana', listGroupsQuerySchema.parse({}));
    expect(repository.criteria?.activeSince).toEqual(new Date('2026-11-24T12:00:00.000Z'));
    expect(repository.criteria?.tab).toBe('ALL');
  });

  it('valida o termo curto, a aba e a ordem', () => {
    expect(listGroupsQuerySchema.safeParse({ search: 'a' }).success).toBe(false);
    expect(listGroupsQuerySchema.safeParse({ tab: 'OUTRA' }).success).toBe(false);
    expect(listGroupsQuerySchema.safeParse({ sort: 'NAME' }).success).toBe(true);
  });
});

describe('GroupsService.detail', () => {
  it('L11: devolve o grupo com os administradores', async () => {
    const { repository, service } = setup();
    repository.detailRow = { ...card('open'), createdAt: NOW, admins: [{ id: 'x', name: 'Ana' }] };
    await expect(service.detail({ groupId: 'open', userId: 'ana' })).resolves.toMatchObject({
      admins: [{ name: 'Ana' }],
    });
  });

  it('CA6: grupo invisível responde GROUP_NOT_FOUND', async () => {
    const { service } = setup();
    await expect(service.detail({ groupId: 'x', userId: 'ana' })).rejects.toMatchObject({
      statusCode: 404,
      code: 'GROUP_NOT_FOUND',
    });
  });
});

describe('GroupsService.join', () => {
  it('CA2: grupo aberto grava o membro com o papel MEMBER', async () => {
    const { repository, service } = setup();
    const result = await service.join({ groupId: 'open', userId: 'ana' });
    expect(result).toEqual({ groupId: 'open', result: 'MEMBER' });
    expect(repository.members).toEqual([
      { groupId: 'open', userId: 'ana', role: 'MEMBER', deleted: false },
    ]);
  });

  it('CA3: quem saiu volta na mesma linha', async () => {
    const { repository, service } = setup();
    repository.members.push({ groupId: 'open', userId: 'ana', role: 'MEMBER', deleted: true });
    await service.join({ groupId: 'open', userId: 'ana' });
    expect(repository.members).toHaveLength(1);
    expect(repository.members[0]?.deleted).toBe(false);
  });

  it('L15: membro ativo recebe ALREADY_MEMBER', async () => {
    const { repository, service } = setup();
    repository.members.push({ groupId: 'closed', userId: 'ana', role: 'MEMBER', deleted: false });
    await expect(service.join({ groupId: 'closed', userId: 'ana' })).rejects.toMatchObject({
      statusCode: 409,
      code: 'ALREADY_MEMBER',
    });
  });

  it('CA4: grupo fechado cria a solicitação e avisa cada administrador na transação', async () => {
    const { repository, sent, service } = setup();
    repository.members.push(
      { groupId: 'closed', userId: 'bruno', role: 'ADMIN', deleted: false },
      { groupId: 'closed', userId: 'elisa', role: 'MEMBER', deleted: false },
      { groupId: 'closed', userId: 'carla', role: 'ADMIN', deleted: false },
    );

    const result = await service.join({ groupId: 'closed', userId: 'ana' });

    expect(result).toEqual({ groupId: 'closed', result: 'PENDING', requestId: 'request-1' });
    expect(repository.lockedGroups).toEqual(['closed']);
    expect(repository.members.some(({ userId }) => userId === 'ana')).toBe(false);
    expect(sent.map(({ notification }) => notification.userId)).toEqual(['bruno', 'carla']);
    expect(sent[0]).toMatchObject({
      tx: TX,
      notification: {
        type: 'GROUP_JOIN_REQUEST',
        referenceLink: '/comunidades/closed/administrar',
        message: 'Um usuário pediu para entrar no grupo Mestres Pokémon.',
      },
    });
  });

  it('L15: solicitação repetida recebe JOIN_REQUEST_PENDING', async () => {
    const { service } = setup();
    await service.join({ groupId: 'closed', userId: 'ana' });
    await expect(service.join({ groupId: 'closed', userId: 'ana' })).rejects.toMatchObject({
      statusCode: 409,
      code: 'JOIN_REQUEST_PENDING',
    });
  });

  it('CA6: grupo suspenso, excluído ou inexistente responde GROUP_NOT_FOUND', async () => {
    const { service } = setup();
    await expect(service.join({ groupId: 'suspenso', userId: 'ana' })).rejects.toMatchObject({
      code: 'GROUP_NOT_FOUND',
    });
  });
});

describe('GroupAccess', () => {
  const access = (role: MemberRole | null) =>
    new GroupAccess({
      findActiveRole: () => Promise.resolve(role),
      findAdminIds: () => Promise.resolve([]),
    });
  const ref = { groupId: 'g', userId: 'u' };

  it('devolve o papel do membro', async () => {
    await expect(access('MEMBER').assertMember(ref)).resolves.toBe('MEMBER');
  });

  it('recusa quem não é membro com NOT_GROUP_MEMBER', async () => {
    await expect(access(null).assertMember(ref)).rejects.toMatchObject({
      statusCode: 403,
      code: 'NOT_GROUP_MEMBER',
    });
  });

  it('só o administrador do grupo passa no assertGroupAdmin', async () => {
    await expect(access('ADMIN').assertGroupAdmin(ref)).resolves.toBeUndefined();
    await expect(access('MEMBER').assertGroupAdmin(ref)).rejects.toMatchObject({
      statusCode: 403,
      code: 'NOT_GROUP_ADMIN',
    });
  });
});
