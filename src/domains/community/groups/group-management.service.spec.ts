import { describe, expect, it } from 'vitest';

import type { MemberRole } from '@/generated/prisma/enums';

import { GroupAccess } from './group-access';
import { GroupAdminGuard } from './group-admin-guard';
import type { GroupManagementRepository } from './group-management.repository';
import { GroupManagementService } from './group-management.service';
import type { ManagedGroup } from './group-management.types';
import { NotGroupAdminError } from './groups.errors';
import type { VisibleGroup } from './groups.types';
import type { CreateGroupInput, UpdateGroupInput } from './groups.validator';

const NOW = new Date('2026-12-02T12:00:00.000Z');
const GROUP: VisibleGroup = { id: 'g1', name: 'Mestres Pokémon', accessType: 'OPEN' };
const ROLES: Partial<Record<string, MemberRole>> = { ana: 'ADMIN', bruno: 'MEMBER' };

const managed = (fields: Partial<ManagedGroup> = {}): ManagedGroup => ({
  id: GROUP.id,
  name: GROUP.name,
  description: null,
  coverImageUrl: null,
  accessType: 'OPEN',
  status: 'ACTIVE',
  createdAt: NOW,
  ...fields,
});

class FakeManagement implements GroupManagementRepository {
  created: { input: CreateGroupInput; creatorId: string }[] = [];
  deleted: { groupId: string; now: Date }[] = [];

  create(input: CreateGroupInput, creatorId: string) {
    this.created.push({ input, creatorId });
    return Promise.resolve(managed({ name: input.name, accessType: input.accessType }));
  }

  update(_groupId: string, changes: UpdateGroupInput) {
    return Promise.resolve(managed(changes));
  }

  softDelete(groupId: string, now: Date) {
    this.deleted.push({ groupId, now });
    return Promise.resolve();
  }
}

function setup() {
  const repository = new FakeManagement();
  const closed: string[] = [];
  const access = new GroupAccess({
    findActiveRole: ({ userId }) => Promise.resolve(ROLES[userId] ?? null),
    findAdminIds: () => Promise.resolve(['ana']),
  });
  const service = new GroupManagementService({
    repository,
    guard: new GroupAdminGuard({ findVisible: () => Promise.resolve(GROUP) }, access),
    rooms: { close: (groupId) => closed.push(groupId) },
    now: () => NOW,
  });
  return { repository, closed, service };
}

describe('GroupManagementService', () => {
  it('CCD043 CA1: cria o grupo com quem criou', async () => {
    const { repository, service } = setup();
    const input: CreateGroupInput = { name: 'Trocas da Copa', accessType: 'CLOSED' };

    await expect(service.create('ana', input)).resolves.toMatchObject({
      name: 'Trocas da Copa',
      accessType: 'CLOSED',
    });
    expect(repository.created).toEqual([{ input, creatorId: 'ana' }]);
  });

  it('CCD043 CA7: o administrador edita o grupo', async () => {
    const { service } = setup();

    await expect(
      service.update({ groupId: GROUP.id, userId: 'ana' }, { name: 'Novo nome' }),
    ).resolves.toMatchObject({ name: 'Novo nome' });
  });

  it('CCD043 CA8: excluir grava a exclusão e tira todos da room do chat', async () => {
    const { repository, closed, service } = setup();

    await service.remove({ groupId: GROUP.id, userId: 'ana' });

    expect(repository.deleted).toEqual([{ groupId: GROUP.id, now: NOW }]);
    expect(closed).toEqual([GROUP.id]);
  });

  it('CCD043 CA10: o membro comum não edita nem exclui', async () => {
    const { repository, closed, service } = setup();
    const member = { groupId: GROUP.id, userId: 'bruno' };

    await expect(service.update(member, { name: 'X' })).rejects.toThrow(NotGroupAdminError);
    await expect(service.remove(member)).rejects.toThrow(NotGroupAdminError);
    expect(repository.deleted).toEqual([]);
    expect(closed).toEqual([]);
  });
});
