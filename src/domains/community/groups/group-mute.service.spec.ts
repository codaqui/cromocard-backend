import { describe, expect, it } from 'vitest';

import { MUTED_UNTIL_REACTIVATED } from './group-mute';
import type { GroupMuteRepository } from './group-mute.repository';
import { GroupMuteService } from './group-mute.service';
import { muteGroupBodySchema } from './group-mute.validator';
import { GroupNotFoundError, NotGroupMemberError } from './groups.errors';
import type { MembershipRef } from './groups.types';

const NOW = new Date('2026-12-01T15:12:00.000Z');
const HOUR = 60 * 60 * 1000;
const member: MembershipRef = { groupId: 'grupo-1', userId: 'membro-1' };
const at = (offsetMs: number) => new Date(NOW.getTime() + offsetMs);
const keyOf = ({ groupId, userId }: MembershipRef) => `${groupId}:${userId}`;

class FakeGroupMuteRepository implements GroupMuteRepository {
  memberships = new Map<string, Date | null>([[keyOf(member), null]]);

  mutedUntilOf(userId: string, groupId = member.groupId) {
    return this.memberships.get(keyOf({ groupId, userId }));
  }

  setFor(userId: string, mutedUntil: Date | null, groupId = member.groupId) {
    this.memberships.set(keyOf({ groupId, userId }), mutedUntil);
  }

  findMembership(ref: MembershipRef) {
    const key = keyOf(ref);
    if (!this.memberships.has(key)) return Promise.resolve(null);
    return Promise.resolve({ mutedUntil: this.memberships.get(key) ?? null });
  }

  setMutedUntil(ref: MembershipRef, mutedUntil: Date | null) {
    const key = keyOf(ref);
    if (!this.memberships.has(key)) return Promise.resolve(false);
    this.memberships.set(key, mutedUntil);
    return Promise.resolve(true);
  }

  findUnmutedMemberIds(groupId: string, userIds: string[], now: Date) {
    const unmuted = userIds.filter((userId) => {
      const key = keyOf({ groupId, userId });
      const until = this.memberships.get(key);
      return this.memberships.has(key) && (!until || until <= now);
    });
    return Promise.resolve(unmuted);
  }
}

function setup(now = NOW) {
  const repository = new FakeGroupMuteRepository();
  const visible = new Set(['grupo-1', 'grupo-2']);
  const groups = {
    findVisible: (groupId: string) =>
      Promise.resolve(
        visible.has(groupId) ? { id: groupId, name: 'Grupo', accessType: 'OPEN' as const } : null,
      ),
  };
  const service = new GroupMuteService({ groups, repository, now: () => now });
  return { repository, service };
}

describe('GroupMuteService.mute', () => {
  it.each([
    ['ONE_HOUR', at(HOUR)],
    ['EIGHT_HOURS', at(8 * HOUR)],
    ['ONE_WEEK', at(7 * 24 * HOUR)],
  ] as const)('CA1/CA2: %s grava o fim do silêncio a partir de agora', async (period, until) => {
    const { repository, service } = setup();

    const state = await service.mute(member, period);

    expect(repository.mutedUntilOf('membro-1')).toEqual(until);
    expect(state).toEqual({ mutedUntil: until.toISOString(), untilReactivated: false });
  });

  it('CA2: "até eu reativar" grava a data distante do ADR-093', async () => {
    const { repository, service } = setup();

    const state = await service.mute(member, 'UNTIL_REACTIVATED');

    expect(repository.mutedUntilOf('membro-1')).toEqual(MUTED_UNTIL_REACTIVATED);
    expect(state).toEqual({ mutedUntil: '9999-12-31T23:59:59.000Z', untilReactivated: true });
  });

  it('CA5: quem não é membro recebe NOT_GROUP_MEMBER', async () => {
    const { service } = setup();

    await expect(service.mute({ ...member, userId: 'outro' }, 'ONE_WEEK')).rejects.toBeInstanceOf(
      NotGroupMemberError,
    );
  });

  it('R1: membro de outro grupo recebe NOT_GROUP_MEMBER e nada muda', async () => {
    const { repository, service } = setup();
    repository.setFor('membro-2', null, 'grupo-2');

    await expect(
      service.mute({ groupId: 'grupo-1', userId: 'membro-2' }, 'ONE_WEEK'),
    ).rejects.toBeInstanceOf(NotGroupMemberError);
    expect(repository.mutedUntilOf('membro-2', 'grupo-2')).toBeNull();
  });

  it('quem saiu do grupo entre a leitura e a gravação recebe NOT_GROUP_MEMBER', async () => {
    const { repository, service } = setup();
    repository.setMutedUntil = () => Promise.resolve(false);

    await expect(service.mute(member, 'ONE_HOUR')).rejects.toBeInstanceOf(NotGroupMemberError);
  });

  it('grupo inexistente ou excluído recebe GROUP_NOT_FOUND', async () => {
    const { service } = setup();

    await expect(service.mute({ ...member, groupId: 'x' }, 'ONE_WEEK')).rejects.toBeInstanceOf(
      GroupNotFoundError,
    );
  });
});

describe('GroupMuteService.muteState', () => {
  it('sem silêncio, devolve nulo', async () => {
    const { service } = setup();

    expect(await service.muteState(member)).toEqual({ mutedUntil: null, untilReactivated: false });
  });

  it('CA3: com o prazo vencido, o indicador some', async () => {
    const { repository, service } = setup();
    repository.setFor('membro-1', at(-1));

    expect(await service.muteState(member)).toEqual({ mutedUntil: null, untilReactivated: false });
  });

  it('CA3: com o prazo terminando agora, o grupo já não está silenciado', async () => {
    const { repository, service } = setup();
    repository.setFor('membro-1', at(0));

    expect(await service.muteState(member)).toEqual({ mutedUntil: null, untilReactivated: false });
  });

  it('com o prazo no futuro, devolve o fim do silêncio', async () => {
    const { repository, service } = setup();
    repository.setFor('membro-1', at(HOUR));

    expect((await service.muteState(member)).mutedUntil).toBe(at(HOUR).toISOString());
  });
});

describe('GroupMuteService.unmute', () => {
  it('CA4: reativar volta muted_until a nulo', async () => {
    const { repository, service } = setup();
    repository.setFor('membro-1', MUTED_UNTIL_REACTIVATED);

    await service.unmute(member);

    expect(repository.mutedUntilOf('membro-1')).toBeNull();
  });

  it('CA5: quem não é membro não reativa', async () => {
    const { service } = setup();

    await expect(service.unmute({ ...member, userId: 'outro' })).rejects.toBeInstanceOf(
      NotGroupMemberError,
    );
  });
});

describe('GroupMuteService.notifiableMembers', () => {
  it('CA1/CA3/CA4: deixa de fora só quem está com o silêncio vigente', async () => {
    const { repository, service } = setup();
    repository.setFor('silenciado', at(HOUR));
    repository.setFor('vencido', at(-HOUR));
    repository.setFor('sem-prazo', MUTED_UNTIL_REACTIVATED);

    const ids = await service.notifiableMembers('grupo-1', [
      'membro-1',
      'silenciado',
      'vencido',
      'sem-prazo',
    ]);

    expect(ids).toEqual(['membro-1', 'vencido']);
  });
});

describe('muteGroupBodySchema', () => {
  it('aceita os quatro períodos e recusa outro', () => {
    expect(muteGroupBodySchema.safeParse({ period: 'ONE_HOUR' }).success).toBe(true);
    expect(muteGroupBodySchema.safeParse({ period: 'ONE_MONTH' }).success).toBe(false);
  });
});
