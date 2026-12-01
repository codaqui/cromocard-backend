import { describe, expect, it } from 'vitest';

import { MUTED_UNTIL_REACTIVATED } from './group-mute';
import { muteGroupBodySchema } from './group-mute.validator';
import { GroupNotFoundError, NotGroupMemberError } from './groups.errors';
import type { GroupsRepository, MemberRef } from './groups.repository';
import { GroupsService } from './groups.service';

const NOW = new Date('2026-12-01T15:12:00.000Z');
const HOUR = 60 * 60 * 1000;
const member: MemberRef = { groupId: 'grupo-1', userId: 'membro-1' };
const at = (offsetMs: number) => new Date(NOW.getTime() + offsetMs);

class FakeGroupsRepository implements GroupsRepository {
  groups = new Set(['grupo-1']);
  members = new Map<string, Date | null>([['membro-1', null]]);

  groupExists(groupId: string) {
    return Promise.resolve(this.groups.has(groupId));
  }

  findMembership({ userId }: MemberRef) {
    if (!this.members.has(userId)) return Promise.resolve(null);
    return Promise.resolve({ mutedUntil: this.members.get(userId) ?? null });
  }

  setMutedUntil({ userId }: MemberRef, mutedUntil: Date | null) {
    if (this.members.has(userId)) this.members.set(userId, mutedUntil);
    return Promise.resolve();
  }

  findUnmutedMemberIds(_groupId: string, userIds: string[], now: Date) {
    const unmuted = userIds.filter((id) => {
      const until = this.members.get(id);
      return this.members.has(id) && (!until || until <= now);
    });
    return Promise.resolve(unmuted);
  }
}

function setup(now = NOW) {
  const repository = new FakeGroupsRepository();
  const service = new GroupsService({ repository, now: () => now });
  return { repository, service };
}

describe('GroupsService.mute', () => {
  it.each([
    ['ONE_HOUR', at(HOUR)],
    ['EIGHT_HOURS', at(8 * HOUR)],
    ['ONE_WEEK', at(7 * 24 * HOUR)],
  ] as const)('CA1/CA2: %s grava o fim do silêncio a partir de agora', async (period, until) => {
    const { repository, service } = setup();

    const state = await service.mute(member, period);

    expect(repository.members.get('membro-1')).toEqual(until);
    expect(state).toEqual({ mutedUntil: until.toISOString(), untilReactivated: false });
  });

  it('CA2: "até eu reativar" grava a data distante do ADR-093', async () => {
    const { repository, service } = setup();

    const state = await service.mute(member, 'UNTIL_REACTIVATED');

    expect(repository.members.get('membro-1')).toEqual(MUTED_UNTIL_REACTIVATED);
    expect(state).toEqual({ mutedUntil: '9999-12-31T23:59:59.000Z', untilReactivated: true });
  });

  it('CA5: quem não é membro recebe NOT_GROUP_MEMBER', async () => {
    const { service } = setup();

    await expect(service.mute({ ...member, userId: 'outro' }, 'ONE_WEEK')).rejects.toBeInstanceOf(
      NotGroupMemberError,
    );
  });

  it('grupo inexistente ou excluído recebe GROUP_NOT_FOUND', async () => {
    const { service } = setup();

    await expect(service.mute({ ...member, groupId: 'x' }, 'ONE_WEEK')).rejects.toBeInstanceOf(
      GroupNotFoundError,
    );
  });
});

describe('GroupsService.muteState', () => {
  it('sem silêncio, devolve nulo', async () => {
    const { service } = setup();

    expect(await service.muteState(member)).toEqual({ mutedUntil: null, untilReactivated: false });
  });

  it('CA3: com o prazo vencido, o indicador some', async () => {
    const { repository, service } = setup();
    repository.members.set('membro-1', at(-1));

    expect(await service.muteState(member)).toEqual({ mutedUntil: null, untilReactivated: false });
  });

  it('com o prazo no futuro, devolve o fim do silêncio', async () => {
    const { repository, service } = setup();
    repository.members.set('membro-1', at(HOUR));

    expect((await service.muteState(member)).mutedUntil).toBe(at(HOUR).toISOString());
  });
});

describe('GroupsService.unmute', () => {
  it('CA4: reativar volta muted_until a nulo', async () => {
    const { repository, service } = setup();
    repository.members.set('membro-1', MUTED_UNTIL_REACTIVATED);

    await service.unmute(member);

    expect(repository.members.get('membro-1')).toBeNull();
  });

  it('CA5: quem não é membro não reativa', async () => {
    const { service } = setup();

    await expect(service.unmute({ ...member, userId: 'outro' })).rejects.toBeInstanceOf(
      NotGroupMemberError,
    );
  });
});

describe('GroupsService.notifiableMembers', () => {
  it('CA1/CA3/CA4: deixa de fora só quem está com o silêncio vigente', async () => {
    const { repository, service } = setup();
    repository.members.set('silenciado', at(HOUR));
    repository.members.set('vencido', at(-HOUR));
    repository.members.set('sem-prazo', MUTED_UNTIL_REACTIVATED);

    const ids = await service.notifiableMembers('grupo-1', [
      'membro-1',
      'silenciado',
      'vencido',
      'sem-prazo',
    ]);

    expect(ids).toEqual(['membro-1', 'vencido']);
  });

  it('sem destinatários, não consulta o banco', async () => {
    const { service } = setup();

    expect(await service.notifiableMembers('grupo-1', [])).toEqual([]);
  });
});

describe('GroupsService.clearOnRejoin', () => {
  it('L11: quem volta ao grupo começa sem silêncio', async () => {
    const { repository, service } = setup();
    repository.members.set('membro-1', at(HOUR));

    await service.clearOnRejoin(member);

    expect(repository.members.get('membro-1')).toBeNull();
  });
});

describe('muteGroupBodySchema', () => {
  it('aceita os quatro períodos e recusa outro', () => {
    expect(muteGroupBodySchema.safeParse({ period: 'ONE_HOUR' }).success).toBe(true);
    expect(muteGroupBodySchema.safeParse({ period: 'ONE_MONTH' }).success).toBe(false);
  });
});
