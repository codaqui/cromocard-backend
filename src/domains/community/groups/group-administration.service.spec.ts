import { describe, expect, it } from 'vitest';

import type { MemberRole } from '@/generated/prisma/enums';
import type { Transaction, TransactionRunner } from '@/lib/transaction';

import { GroupAccess } from './group-access';
import { GroupAdminGuard } from './group-admin-guard';
import type { GroupAdministrationRepository, Review } from './group-administration.repository';
import { GroupAdministrationService } from './group-administration.service';
import type {
  MemberSearch,
  MemberView,
  PendingRequest,
  PinChange,
} from './group-administration.types';
import {
  CannotRemoveCreatorError,
  GroupMessageNotFoundError,
  GroupNotFoundError,
  JoinRequestAlreadyReviewedError,
  JoinRequestNotFoundError,
  LastGroupAdminError,
  MemberNotFoundError,
  NotGroupAdminError,
} from './groups.errors';
import type { GroupNotification, MembershipRef, VisibleGroup } from './groups.types';

const NOW = new Date('2026-12-02T12:00:00.000Z');
const TX = {} as Transaction;
const GROUP: VisibleGroup = { id: 'g1', name: 'Mestres Pokémon', accessType: 'CLOSED' };
const JOINED = new Date('2026-11-01T12:00:00.000Z');
const admin = (userId = 'ana'): MembershipRef => ({ groupId: GROUP.id, userId });
const target = (userId: string, by = 'ana') => ({ admin: admin(by), userId });

const view = (userId: string, role: MemberRole): MemberView => ({
  userId,
  name: userId,
  username: null,
  avatarUrl: null,
  role,
  joinedAt: JOINED,
});

class FakeAdministration implements GroupAdministrationRepository {
  members = new Map<string, MemberRole>([
    ['ana', 'ADMIN'],
    ['bruno', 'MEMBER'],
    ['criador', 'ADMIN'],
  ]);
  requests = new Map<string, PendingRequest>([
    ['r1', { id: 'r1', userId: 'zeca', status: 'PENDING' }],
    ['r2', { id: 'r2', userId: 'yara', status: 'APPROVED' }],
  ]);
  reviews: Review[] = [];
  pins: PinChange[] = [];
  removed: string[] = [];

  findPendingRequests() {
    return Promise.resolve({ items: [], total: 0 });
  }

  findRequest(_groupId: string, requestId: string) {
    return Promise.resolve(this.requests.get(requestId) ?? null);
  }

  review(request: PendingRequest, decision: Review) {
    this.reviews.push(decision);
    return Promise.resolve({
      id: request.id,
      status: decision.status,
      createdAt: JOINED,
      reviewedAt: decision.now,
      user: {
        id: request.userId,
        name: request.userId,
        username: null,
        city: null,
        avatarUrl: null,
      },
    });
  }

  findMembers(search: MemberSearch) {
    const items = [...this.members].map(([userId, role]) => view(userId, role));
    return Promise.resolve({ items: items.slice(0, search.pageSize), total: items.length });
  }

  findMember({ userId }: MembershipRef) {
    const role = this.members.get(userId);
    return Promise.resolve(role ? view(userId, role) : null);
  }

  countAdmins() {
    return Promise.resolve([...this.members.values()].filter((role) => role === 'ADMIN').length);
  }

  findCreatorId() {
    return Promise.resolve('criador');
  }

  changeRole({ userId }: MembershipRef, role: MemberRole) {
    this.members.set(userId, role);
    return Promise.resolve(view(userId, role));
  }

  removeMember({ userId }: MembershipRef) {
    this.members.delete(userId);
    this.removed.push(userId);
    return Promise.resolve();
  }

  hasMessage(_groupId: string, messageId: string) {
    return Promise.resolve(messageId === 'm1');
  }

  setPin(change: PinChange) {
    this.pins.push(change);
    const pinned = change.pinnedById !== null;
    return Promise.resolve({
      id: change.messageId,
      pinned,
      pinnedAt: pinned ? change.now : null,
      pinnedBy: change.pinnedById ? { id: change.pinnedById, name: change.pinnedById } : null,
    });
  }
}

function setup() {
  const repository = new FakeAdministration();
  const locked: string[] = [];
  const admitted: { ref: MembershipRef; tx?: Transaction }[] = [];
  const evicted: string[] = [];
  const notifications: GroupNotification[] = [];
  const access = new GroupAccess({
    findActiveRole: ({ userId }) => Promise.resolve(repository.members.get(userId) ?? null),
    findAdminIds: () => Promise.resolve([]),
  });
  const guard = new GroupAdminGuard(
    { findVisible: (id) => Promise.resolve(id === GROUP.id ? GROUP : null) },
    access,
  );
  const runInTransaction: TransactionRunner = (work) => work(TX);
  const service = new GroupAdministrationService({
    repository,
    memberships: {
      lockGroup: (groupId) => {
        locked.push(groupId);
        return Promise.resolve();
      },
      upsertMember: (ref, tx) => {
        admitted.push({ ref, tx });
        return Promise.resolve();
      },
    },
    guard,
    notifier: {
      notify: (notification) => {
        notifications.push(notification);
        return Promise.resolve();
      },
    },
    rooms: { removeMember: (groupId, userId) => evicted.push(`${groupId}:${userId}`) },
    runInTransaction,
    now: () => NOW,
  });
  return { repository, locked, admitted, evicted, notifications, service };
}

describe('GroupAdministrationService — solicitações', () => {
  it('CCD043 CA3 e CA17: aprovar grava a revisão, admite o solicitante e o avisa', async () => {
    const { repository, locked, admitted, notifications, service } = setup();

    const reviewed = await service.review(admin(), 'r1', 'APPROVED');

    expect(reviewed).toMatchObject({ status: 'APPROVED', reviewedAt: NOW });
    expect(repository.reviews).toEqual([{ status: 'APPROVED', reviewedById: 'ana', now: NOW }]);
    expect(locked).toEqual([GROUP.id]);
    expect(admitted).toEqual([{ ref: { groupId: GROUP.id, userId: 'zeca' }, tx: TX }]);
    expect(notifications.map(({ userId, type }) => [userId, type])).toEqual([
      ['zeca', 'GROUP_JOIN_APPROVED'],
    ]);
  });

  it('CCD043 CA4 e CA17: recusar não admite e avisa a recusa', async () => {
    const { admitted, notifications, service } = setup();

    await service.review(admin(), 'r1', 'REJECTED');

    expect(admitted).toEqual([]);
    expect(notifications.map(({ type }) => type)).toEqual(['GROUP_JOIN_REJECTED']);
  });

  it('CCD043: solicitação inexistente ou já respondida é recusada', async () => {
    const { service } = setup();

    await expect(service.review(admin(), 'nada', 'APPROVED')).rejects.toThrow(
      JoinRequestNotFoundError,
    );
    await expect(service.review(admin(), 'r2', 'APPROVED')).rejects.toThrow(
      JoinRequestAlreadyReviewedError,
    );
  });

  it('CCD043 CA10: só o administrador de um grupo visível administra', async () => {
    const { service } = setup();
    const page = { page: 1, pageSize: 20 };

    await expect(service.listRequests(admin('bruno'), page)).rejects.toThrow(NotGroupAdminError);
    await expect(service.listRequests({ groupId: 'sumiu', userId: 'ana' }, page)).rejects.toThrow(
      GroupNotFoundError,
    );
    await expect(service.listRequests(admin(), page)).resolves.toMatchObject({
      meta: { page: 1, pageSize: 20, total: 0 },
    });
  });
});

describe('GroupAdministrationService — membros', () => {
  it('CCD043 CA16: lista os membros com a paginação', async () => {
    const { service } = setup();

    const { items, meta } = await service.listMembers(admin(), { page: 1, pageSize: 2 });

    expect(items).toHaveLength(2);
    expect(meta).toMatchObject({ total: 3, totalPages: 2 });
  });

  it('CCD043 CA6: promove o membro; a mesma função não muda nada', async () => {
    const { repository, service } = setup();

    await expect(service.changeRole(target('bruno'), 'ADMIN')).resolves.toMatchObject({
      role: 'ADMIN',
    });
    await expect(service.changeRole(target('ana'), 'ADMIN')).resolves.toMatchObject({
      role: 'ADMIN',
    });
    expect(repository.members.get('bruno')).toBe('ADMIN');
  });

  it('CCD043 CA14: o último administrador não se rebaixa', async () => {
    const { repository, service } = setup();
    repository.members.delete('criador');

    await expect(service.changeRole(target('ana'), 'MEMBER')).rejects.toThrow(LastGroupAdminError);
    expect(repository.members.get('ana')).toBe('ADMIN');
  });

  it('CCD043 CA5 e CA17: remover tira o membro, o avisa e o tira da room do chat', async () => {
    const { repository, evicted, notifications, service } = setup();

    await service.removeMember(target('bruno'));

    expect(repository.removed).toEqual(['bruno']);
    expect(notifications.map(({ userId, type }) => [userId, type])).toEqual([
      ['bruno', 'GROUP_MEMBER_REMOVED'],
    ]);
    expect(evicted).toEqual([`${GROUP.id}:bruno`]);
  });

  it('CCD043 CA14: o criador não é removido, e o último administrador também não', async () => {
    const { repository, evicted, service } = setup();

    await expect(service.removeMember(target('criador'))).rejects.toThrow(CannotRemoveCreatorError);
    repository.members.delete('criador');
    repository.members.set('bia', 'ADMIN');
    await service.removeMember(target('bia'));
    await expect(service.removeMember(target('ana'))).rejects.toThrow(LastGroupAdminError);
    expect(evicted).toEqual([`${GROUP.id}:bia`]);
  });

  it('CCD043: membro que não está no grupo responde MEMBER_NOT_FOUND', async () => {
    const { service } = setup();

    await expect(service.removeMember(target('zeca'))).rejects.toThrow(MemberNotFoundError);
  });

  it('CCD044 CA13: o membro sai e deixa a room; o único administrador não sai', async () => {
    const { repository, evicted, service } = setup();

    await service.leave(admin('bruno'));
    repository.members.delete('criador');

    await expect(service.leave(admin('ana'))).rejects.toThrow(LastGroupAdminError);
    expect(repository.removed).toEqual(['bruno']);
    expect(evicted).toEqual([`${GROUP.id}:bruno`]);
  });
});

describe('GroupAdministrationService — mensagem fixada', () => {
  it('CCD043 CA9 e CA15: fixa guardando quem fixou e desafixa limpando', async () => {
    const { repository, locked, service } = setup();

    await expect(service.setPin(admin(), 'm1', true)).resolves.toMatchObject({
      pinned: true,
      pinnedBy: { id: 'ana' },
    });
    await expect(service.setPin(admin(), 'm1', false)).resolves.toMatchObject({
      pinned: false,
      pinnedBy: null,
    });
    expect(repository.pins.map(({ pinnedById }) => pinnedById)).toEqual(['ana', null]);
    expect(locked).toEqual([GROUP.id, GROUP.id]);
  });

  it('CCD043: mensagem excluída ou de outro grupo responde GROUP_MESSAGE_NOT_FOUND', async () => {
    const { repository, service } = setup();

    await expect(service.setPin(admin(), 'outra', true)).rejects.toThrow(GroupMessageNotFoundError);
    expect(repository.pins).toEqual([]);
  });
});
