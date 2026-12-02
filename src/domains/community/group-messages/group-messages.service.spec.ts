import { describe, expect, it } from 'vitest';

import { GroupAccess } from '@/domains/community/groups/group-access';
import { GroupNotFoundError, NotGroupMemberError } from '@/domains/community/groups/groups.errors';
import type { MembershipRef } from '@/domains/community/groups/groups.types';
import type { GroupStatus, MemberRole } from '@/generated/prisma/enums';

import { GroupSuspendedError, MessageBlockedError } from './group-messages.errors';
import type { GroupMessagesRepository, HeaderData } from './group-messages.repository';
import { type GroupMessageEvent, GroupMessagesService } from './group-messages.service';
import type { ChatGroup, GroupChatMessage, NewGroupMessage } from './group-messages.types';
import { groupMessagesQuerySchema } from './group-messages.validator';

const NOW = new Date('2026-12-02T12:00:00.000Z');
const ROLES: Partial<Record<string, MemberRole>> = {
  ana: 'ADMIN',
  bruno: 'MEMBER',
  carla: 'MEMBER',
};
const HEADER: HeaderData = { description: 'Trocas', memberCount: 3, pinnedMessage: null };
const member = (userId: string, groupId = 'ativo'): MembershipRef => ({ groupId, userId });

class FakeMessages implements GroupMessagesRepository {
  created: NewGroupMessage[] = [];
  recipientCalls: { groupId: string; authorId: string; now: Date }[] = [];

  constructor(private readonly groups: ChatGroup[]) {}

  findChatGroup(groupId: string) {
    return Promise.resolve(this.groups.find(({ id }) => id === groupId) ?? null);
  }

  findHeaderData() {
    return Promise.resolve(HEADER);
  }

  listMessages() {
    return Promise.resolve({ items: [], nextCursor: null });
  }

  create(message: NewGroupMessage): Promise<GroupChatMessage> {
    this.created.push(message);
    return Promise.resolve({
      id: `m${String(this.created.length)}`,
      groupId: message.groupId,
      contentType: 'TEXT',
      content: message.content,
      pinned: false,
      createdAt: NOW,
      author: { id: message.authorId, name: message.authorId, username: null, avatarUrl: null },
    });
  }

  findRecipientIds(groupId: string, authorId: string, now: Date) {
    this.recipientCalls.push({ groupId, authorId, now });
    return Promise.resolve(['bruno']);
  }
}

const group = (id: string, status: GroupStatus): ChatGroup => ({ id, name: id, status });

function setup() {
  const repository = new FakeMessages([group('ativo', 'ACTIVE'), group('suspenso', 'SUSPENDED')]);
  const events: GroupMessageEvent[] = [];
  const service = new GroupMessagesService({
    repository,
    access: new GroupAccess({
      findActiveRole: ({ userId }) => Promise.resolve(ROLES[userId] ?? null),
      findAdminIds: () => Promise.resolve(['ana']),
    }),
    notifier: {
      notifyGroupMessage: (event) => {
        events.push(event);
        return Promise.resolve();
      },
    },
    now: () => NOW,
  });
  return { repository, events, service };
}

describe('GroupMessagesService', () => {
  it('CCD044 CA5: o cabeçalho junta o grupo, a função de quem pede e a fixada', async () => {
    const { service } = setup();

    await expect(service.header(member('ana'))).resolves.toEqual({
      id: 'ativo',
      name: 'ativo',
      status: 'ACTIVE',
      myRole: 'ADMIN',
      ...HEADER,
    });
  });

  it('CCD044 CA9: quem não é membro não lê; grupo inexistente responde GROUP_NOT_FOUND', async () => {
    const { service } = setup();
    const query = groupMessagesQuerySchema.parse({});

    await expect(service.history(member('zeca'), query)).rejects.toThrow(NotGroupMemberError);
    await expect(service.history(member('ana', 'sumiu'), query)).rejects.toThrow(
      GroupNotFoundError,
    );
  });

  it('CCD044 CA7: no grupo suspenso o membro lê, mas não envia', async () => {
    const { repository, service } = setup();

    await expect(service.assertCanRead(member('bruno', 'suspenso'))).resolves.toBeUndefined();
    await expect(service.send('bruno', { groupId: 'suspenso', content: 'Oi' })).rejects.toThrow(
      GroupSuspendedError,
    );
    expect(repository.created).toEqual([]);
  });

  it('CCD044 CA2 e CA12: grava a mensagem e avisa os outros membros que não silenciaram', async () => {
    const { repository, events, service } = setup();

    const message = await service.send('ana', {
      groupId: 'ativo',
      content: 'Alguém tem Charizard?',
    });

    expect(repository.created).toEqual([
      { groupId: 'ativo', authorId: 'ana', content: 'Alguém tem Charizard?' },
    ]);
    expect(repository.recipientCalls).toEqual([{ groupId: 'ativo', authorId: 'ana', now: NOW }]);
    expect(events).toEqual([{ group: group('ativo', 'ACTIVE'), message, recipientIds: ['bruno'] }]);
  });

  it('CCD044 CA6: telefone ou pagamento por fora é bloqueado e não é gravado', async () => {
    const { repository, events, service } = setup();

    await expect(
      service.send('ana', { groupId: 'ativo', content: 'Me chama no zap 11 99999-8888' }),
    ).rejects.toThrow(MessageBlockedError);
    expect(repository.created).toEqual([]);
    expect(events).toEqual([]);
  });

  it('CCD044 CA9: quem não é membro não envia', async () => {
    const { repository, service } = setup();

    await expect(service.send('zeca', { groupId: 'ativo', content: 'Oi' })).rejects.toThrow(
      NotGroupMemberError,
    );
    expect(repository.created).toEqual([]);
  });
});
