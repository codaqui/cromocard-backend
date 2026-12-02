import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ContactBlockedError,
  ContactNotFoundError,
  ConversationNotFoundError,
  ReplyTargetInvalidError,
  ReplyTargetUnavailableError,
} from './chat.errors';
import {
  ChatService,
  type ChatStore,
  type ContactsStore,
  type NewMessageNotifier,
} from './chat.service';
import type { ChatMessage, ConversationSummary } from './chat.types';

const ANA = 'ana';
const CONVERSATION = '0199a000-0000-7000-8000-000000000001';

const summary = (changes: Partial<ConversationSummary> = {}): ConversationSummary => ({
  id: CONVERSATION,
  contact: { id: 'elisa', name: 'Elisa', username: 'elisa.raras', avatarUrl: null, verified: true },
  block: null,
  lastMessage: { content: 'Combinado, compro pelo anúncio.', fromMe: true, createdAt: new Date() },
  unreadCount: 0,
  createdAt: new Date(),
  ...changes,
});

const message: ChatMessage = {
  id: 'm1',
  conversationId: CONVERSATION,
  author: { id: ANA, name: 'Ana', username: 'ana' },
  content: 'Oi',
  isRead: false,
  createdAt: new Date(),
  replyTo: null,
};
const QUOTED = '0199a000-0000-7000-8000-0000000000aa';

let store: { [K in keyof ChatStore]: ReturnType<typeof vi.fn> };
let contacts: { [K in keyof ContactsStore]: ReturnType<typeof vi.fn> };
let notifier: { notifyNewMessage: ReturnType<typeof vi.fn> };
let service: ChatService;

beforeEach(() => {
  store = {
    listConversations: vi.fn().mockResolvedValue({ items: [summary()], total: 1 }),
    countConversations: vi.fn().mockResolvedValue({ all: 4, unread: 2 }),
    findConversation: vi.fn().mockResolvedValue(summary()),
    listMessages: vi.fn().mockResolvedValue({ items: [message], nextCursor: null }),
    markAsRead: vi.fn().mockResolvedValue(undefined),
    createMessage: vi.fn().mockResolvedValue(message),
    findOrCreateDirectConversation: vi.fn().mockResolvedValue({ id: CONVERSATION, created: true }),
    findReplyTarget: vi.fn().mockResolvedValue({ conversationId: CONVERSATION, deletedAt: null }),
    listPartnerIds: vi.fn().mockResolvedValue(['elisa']),
  };
  contacts = {
    search: vi.fn().mockResolvedValue([]),
    isReachable: vi.fn().mockResolvedValue(true),
  };
  notifier = { notifyNewMessage: vi.fn().mockResolvedValue(undefined) };
  service = new ChatService(
    store as unknown as ChatStore,
    contacts as unknown as ContactsStore,
    notifier as unknown as NewMessageNotifier,
  );
});

describe('listConversations', () => {
  it('CA12: repassa busca, aba e página, e junta os totais para o selo e as abas', async () => {
    const result = await service.listConversations(ANA, {
      page: 2,
      pageSize: 10,
      q: 'ren',
      filter: 'unread',
    });

    expect(store.listConversations).toHaveBeenCalledWith(ANA, {
      q: 'ren',
      filter: 'unread',
      skip: 10,
      take: 10,
    });
    expect(result.meta).toEqual({
      page: 2,
      pageSize: 10,
      total: 1,
      totalPages: 1,
      totals: { all: 4, unread: 2 },
    });
  });
});

describe('participação (R1)', () => {
  it.each([
    ['ler as mensagens', () => service.listMessages(ANA, CONVERSATION, { limit: 30 })],
    ['marcar como lidas', () => service.markAsRead(ANA, CONVERSATION)],
    ['enviar', () => service.sendMessage(ANA, { conversationId: CONVERSATION, content: 'Oi' })],
  ])('CA7: responde 404 ao %s numa conversa de outras pessoas', async (_case, call) => {
    store.findConversation.mockResolvedValue(null);

    await expect(call()).rejects.toBeInstanceOf(ConversationNotFoundError);
    expect(store.listMessages).not.toHaveBeenCalled();
    expect(store.markAsRead).not.toHaveBeenCalled();
    expect(store.createMessage).not.toHaveBeenCalled();
  });
});

describe('mensagens', () => {
  it('CA1: devolve as mensagens com o cursor das anteriores', async () => {
    store.listMessages.mockResolvedValue({ items: [message], nextCursor: 'm0' });

    await expect(service.listMessages(ANA, CONVERSATION, { limit: 30 })).resolves.toEqual({
      items: [message],
      meta: { nextCursor: 'm0' },
    });
  });

  it('CA3: marca como lidas as recebidas da conversa', async () => {
    await service.markAsRead(ANA, CONVERSATION);

    expect(store.markAsRead).toHaveBeenCalledWith(CONVERSATION, ANA);
  });

  it('CA16: grava a mensagem e diz quem recebe', async () => {
    await expect(
      service.sendMessage(ANA, { conversationId: CONVERSATION, content: 'Oi' }),
    ).resolves.toEqual({
      message,
      recipientId: 'elisa',
    });
    expect(store.createMessage).toHaveBeenCalledWith({
      conversationId: CONVERSATION,
      content: 'Oi',
      authorId: ANA,
    });
    expect(store.findReplyTarget).not.toHaveBeenCalled();
  });

  it.each(['BY_ME', 'BY_CONTACT'] as const)(
    'CA5: recusa a mensagem com o contato bloqueado (%s), sem gravar',
    async (block) => {
      store.findConversation.mockResolvedValue(summary({ block }));

      await expect(
        service.sendMessage(ANA, { conversationId: CONVERSATION, content: 'Oi' }),
      ).rejects.toBeInstanceOf(ContactBlockedError);
      expect(store.createMessage).not.toHaveBeenCalled();
    },
  );
});

describe('responder uma mensagem (CCD045)', () => {
  const reply = { conversationId: CONVERSATION, content: 'Quero sim', replyToId: QUOTED };

  it('CA1: grava a resposta com a mensagem citada', async () => {
    await service.sendMessage(ANA, reply);

    expect(store.findReplyTarget).toHaveBeenCalledWith(QUOTED);
    expect(store.createMessage).toHaveBeenCalledWith({ ...reply, authorId: ANA });
  });

  it.each([
    ['de outra conversa', { conversationId: 'outra', deletedAt: null }],
    ['que não existe', null],
  ])('CA5: recusa com 400 a citação %s, sem gravar', async (_case, target) => {
    store.findReplyTarget.mockResolvedValue(target);

    await expect(service.sendMessage(ANA, reply)).rejects.toBeInstanceOf(ReplyTargetInvalidError);
    expect(store.createMessage).not.toHaveBeenCalled();
    expect(notifier.notifyNewMessage).not.toHaveBeenCalled();
  });

  it('CCD053 CA16: depois de gravar, avisa quem recebe com o autor e o texto da mensagem', async () => {
    await service.sendMessage(ANA, { conversationId: CONVERSATION, content: 'Oi' });

    expect(notifier.notifyNewMessage).toHaveBeenCalledWith({
      recipientId: 'elisa',
      conversationId: CONVERSATION,
      author: message.author,
      content: 'Oi',
    });
  });

  it('CA4: recusa com 422 a citação de uma mensagem excluída, sem gravar', async () => {
    store.findReplyTarget.mockResolvedValue({
      conversationId: CONVERSATION,
      deletedAt: new Date(),
    });

    await expect(service.sendMessage(ANA, reply)).rejects.toBeInstanceOf(
      ReplyTargetUnavailableError,
    );
    expect(store.createMessage).not.toHaveBeenCalled();
  });

  it('CA8: com bloqueio, recusa antes de olhar a citação', async () => {
    store.findConversation.mockResolvedValue(summary({ block: 'BY_CONTACT' }));

    await expect(service.sendMessage(ANA, reply)).rejects.toBeInstanceOf(ContactBlockedError);
    expect(store.findReplyTarget).not.toHaveBeenCalled();
  });

  it('CA7: se a gravação falhar, o erro sobe e nada é devolvido para emitir', async () => {
    store.createMessage.mockRejectedValue(new Error('banco fora do ar'));

    await expect(service.sendMessage(ANA, reply)).rejects.toThrow('banco fora do ar');
  });
});

describe('Nova conversa (R13)', () => {
  it('CA13: cria a conversa com quem ainda não tinha', async () => {
    const result = await service.startConversation(ANA, 'renan');

    expect(store.findOrCreateDirectConversation).toHaveBeenCalledWith(ANA, 'renan');
    expect(result).toMatchObject({ conversation: { id: CONVERSATION }, created: true });
  });

  it('CA13: reaproveita a conversa que já existe, sem criar outra', async () => {
    store.findOrCreateDirectConversation.mockResolvedValue({ id: CONVERSATION, created: false });

    const result = await service.startConversation(ANA, 'elisa');

    expect(result).toMatchObject({ conversation: { id: CONVERSATION }, created: false });
  });

  it('CA14: recusa com 404 quem está bloqueado, suspenso ou não existe', async () => {
    contacts.isReachable.mockResolvedValue(false);

    await expect(service.startConversation(ANA, 'gabriela')).rejects.toBeInstanceOf(
      ContactNotFoundError,
    );
    expect(store.findOrCreateDirectConversation).not.toHaveBeenCalled();
  });

  it('repassa a busca de contatos com a aba', async () => {
    await service.listContacts(ANA, { q: 'ren', scope: 'groups' });

    expect(contacts.search).toHaveBeenCalledWith(ANA, { q: 'ren', scope: 'groups' });
  });
});

describe('presença (R15)', () => {
  it('lista com quem o usuário conversa, para avisar o online', async () => {
    await expect(service.listPartnerIds(ANA)).resolves.toEqual(['elisa']);
  });
});
