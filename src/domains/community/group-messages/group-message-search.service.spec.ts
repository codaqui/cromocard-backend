import { describe, expect, it } from 'vitest';

import {
  GroupMessageNotFoundError,
  NotGroupMemberError,
} from '@/domains/community/groups/groups.errors';
import type { MembershipRef } from '@/domains/community/groups/groups.types';

import type {
  GroupMessageSearchRepository,
  MessageContext,
  SearchPage,
} from './group-message-search.repository';
import { type ChatReadAccess, GroupMessageSearchService } from './group-message-search.service';
import { groupMessageSearchQuerySchema } from './group-message-search.validator';

const MEMBER: MembershipRef = { groupId: 'group-1', userId: 'ana' };
const OUTSIDER: MembershipRef = { groupId: 'group-1', userId: 'zeca' };
const PAGE: SearchPage = { items: [], nextCursor: null, total: 0 };
const CONTEXT: MessageContext = { items: [], olderCursor: null, newerCursor: null };

class FakeSearchRepository implements GroupMessageSearchRepository {
  calls: string[] = [];

  constructor(private readonly messageIds: string[]) {}

  search(groupId: string) {
    this.calls.push(`search:${groupId}`);
    return Promise.resolve(PAGE);
  }

  hasMessage(_groupId: string, messageId: string) {
    return Promise.resolve(this.messageIds.includes(messageId));
  }

  findContext(groupId: string, messageId: string) {
    this.calls.push(`context:${groupId}:${messageId}`);
    return Promise.resolve(CONTEXT);
  }
}

const readAccess: ChatReadAccess = {
  assertCanRead: (ref) =>
    ref.userId === MEMBER.userId ? Promise.resolve() : Promise.reject(new NotGroupMemberError()),
};

function setup(messageIds: string[] = ['message-1']) {
  const repository = new FakeSearchRepository(messageIds);
  return { repository, service: new GroupMessageSearchService(repository, readAccess) };
}

describe('GroupMessageSearchService', () => {
  it('CCD042 CA1: o membro busca no grupo dele', async () => {
    const { repository, service } = setup();
    const query = groupMessageSearchQuerySchema.parse({ q: 'charizard' });

    await expect(service.search(MEMBER, query)).resolves.toBe(PAGE);
    expect(repository.calls).toEqual(['search:group-1']);
  });

  it('CCD042 CA6: quem não é membro não busca', async () => {
    const { repository, service } = setup();
    const query = groupMessageSearchQuerySchema.parse({ q: 'charizard' });

    await expect(service.search(OUTSIDER, query)).rejects.toThrow(NotGroupMemberError);
    expect(repository.calls).toEqual([]);
  });

  it('CCD042 CA10: devolve as mensagens ao redor da mensagem do grupo', async () => {
    const { repository, service } = setup();

    await expect(service.context(MEMBER, 'message-1')).resolves.toBe(CONTEXT);
    expect(repository.calls).toEqual(['context:group-1:message-1']);
  });

  it('CCD042: mensagem fora do grupo ou excluída responde GROUP_MESSAGE_NOT_FOUND', async () => {
    const { repository, service } = setup([]);

    await expect(service.context(MEMBER, 'message-1')).rejects.toThrow(GroupMessageNotFoundError);
    expect(repository.calls).toEqual([]);
  });

  it('CCD042 CA6: quem não é membro não vê o contexto', async () => {
    const { service } = setup();

    await expect(service.context(OUTSIDER, 'message-1')).rejects.toThrow(NotGroupMemberError);
  });
});
