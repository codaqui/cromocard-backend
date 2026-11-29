import { beforeEach, describe, expect, it } from 'vitest';

import { InMemoryNotificationsRepository } from './notifications.doubles';
import { NotificationNotFoundError } from './notifications.errors';
import type { NotificationRecord } from './notifications.repository';
import { NotificationsService } from './notifications.service';
import { type ListNotificationsQuery, NOTIFICATIONS_PAGE_SIZE } from './notifications.validator';

const ANA = '0199a000-0000-7000-8000-00000000000a';
const BRUNO = '0199a000-0000-7000-8000-00000000000b';

const query = (overrides: Partial<ListNotificationsQuery> = {}): ListNotificationsQuery => ({
  limit: NOTIFICATIONS_PAGE_SIZE,
  filter: 'ALL',
  ...overrides,
});

describe('NotificationsService', () => {
  let repository: InMemoryNotificationsRepository;
  let service: NotificationsService;
  let published: NotificationRecord[];
  let blockedInApp: Set<string>;
  let logged: { details: object; message: string }[];

  beforeEach(() => {
    repository = new InMemoryNotificationsRepository();
    published = [];
    blockedInApp = new Set();
    logged = [];
    service = new NotificationsService({
      repository,
      preferences: {
        allowsInApp: (userId, type) => Promise.resolve(!blockedInApp.has(`${userId}:${type}`)),
      },
      publisher: { publish: (records) => published.push(...records) },
      logger: { error: (details, message) => logged.push({ details, message }) },
    });
  });

  describe('list', () => {
    it('CA1: lista só as do usuário, da mais recente para a mais antiga, com o total de não lidas', async () => {
      const oldest = repository.seed({ userId: ANA, isRead: true });
      repository.seed({ userId: ANA });
      repository.seed({ userId: BRUNO });
      repository.seed({ userId: ANA });
      const newest = repository.seed({ userId: ANA });

      const page = await service.list(ANA, query());

      expect(page.items.map(({ id }) => id)).toHaveLength(4);
      expect(page.items[0]?.id).toBe(newest.id);
      expect(page.items.at(-1)?.id).toBe(oldest.id);
      expect(page.counts).toMatchObject({ ALL: 4, UNREAD: 3 });
      expect(page.nextCursor).toBeNull();
    });

    it('CA7: a notificação do disparo global vem com a categoria de aviso da plataforma', async () => {
      repository.seed({ userId: ANA, type: 'GLOBAL', title: 'Manutenção no sábado' });

      const [item] = (await service.list(ANA, query())).items;

      expect(item).toMatchObject({ title: 'Manutenção no sábado', category: 'PLATFORM' });
      expect(item).not.toHaveProperty('userId');
    });

    it('CA17: devolve 50 por vez e o cursor da próxima página até acabar', async () => {
      Array.from({ length: 60 }, () => repository.seed({ userId: ANA }));

      const first = await service.list(ANA, query());
      const second = await service.list(ANA, query({ cursor: first.nextCursor ?? undefined }));

      expect(first.items).toHaveLength(50);
      expect(first.nextCursor).toBe(first.items.at(-1)?.id);
      expect(second.items).toHaveLength(10);
      expect(second.nextCursor).toBeNull();
    });

    it('CA18: filtra por categoria e conta cada categoria', async () => {
      const message = repository.seed({ userId: ANA, type: 'NEW_MESSAGE' });
      repository.seed({ userId: ANA, type: 'GLOBAL' });
      repository.seed({ userId: ANA, type: 'CATALOG_REQUEST', isRead: true });

      const page = await service.list(ANA, query({ filter: 'MESSAGES' }));

      expect(page.items.map(({ id }) => id)).toEqual([message.id]);
      expect(page.counts).toEqual({
        ALL: 3,
        UNREAD: 2,
        MESSAGES: 1,
        GROUPS: 0,
        PLATFORM: 2,
        ORDERS: 0,
      });
    });

    it('filtra só as não lidas', async () => {
      repository.seed({ userId: ANA, isRead: true });
      const unread = repository.seed({ userId: ANA });

      const page = await service.list(ANA, query({ filter: 'UNREAD' }));

      expect(page.items.map(({ id }) => id)).toEqual([unread.id]);
    });

    it('categoria sem nenhum tipo ainda (pedidos) volta vazia', async () => {
      repository.seed({ userId: ANA });

      await expect(service.list(ANA, query({ filter: 'ORDERS' }))).resolves.toMatchObject({
        items: [],
      });
    });
  });

  describe('markAsRead', () => {
    it('CA2: marca a notificação como lida e devolve a notificação', async () => {
      const notification = repository.seed({ userId: ANA, referenceLink: '/pedidos/1' });

      const read = await service.markAsRead(ANA, notification.id);

      expect(read).toMatchObject({
        id: notification.id,
        isRead: true,
        referenceLink: '/pedidos/1',
      });
      expect((await service.list(ANA, query())).counts.UNREAD).toBe(0);
    });

    it('CA9: a notificação de outro usuário responde 404 e continua não lida', async () => {
      const notification = repository.seed({ userId: BRUNO });

      await expect(service.markAsRead(ANA, notification.id)).rejects.toBeInstanceOf(
        NotificationNotFoundError,
      );
      expect(repository.records[0]?.isRead).toBe(false);
    });
  });

  describe('notify', () => {
    const message = {
      userId: ANA,
      title: '@bruno',
      message: 'Oi, ainda tem a carta?',
      type: 'NEW_MESSAGE' as const,
      referenceLink: '/mensagens?conversa=1',
    };

    it('CA6: grava a notificação e publica só para o destinatário', async () => {
      await service.notify(message);

      expect(repository.records).toHaveLength(1);
      expect(published.map(({ userId, title }) => ({ userId, title }))).toEqual([
        { userId: ANA, title: '@bruno' },
      ]);
    });

    it('CA23: com o site desligado para o evento, não grava nem publica', async () => {
      blockedInApp.add(`${ANA}:NEW_MESSAGE`);

      await service.notify(message);

      expect(repository.records).toHaveLength(0);
      expect(published).toHaveLength(0);
    });

    it('CA6: se a gravação falha, nada é publicado', async () => {
      repository.create = () => Promise.reject(new Error('banco fora do ar'));

      await expect(service.notify(message)).rejects.toThrow('banco fora do ar');
      expect(published).toHaveLength(0);
    });
  });

  describe('publishDispatch', () => {
    it('CA21: publica as notificações gravadas pelo disparo global', async () => {
      repository.seed({ userId: ANA, type: 'GLOBAL' });
      repository.seed({ userId: BRUNO, type: 'GLOBAL' });

      await service.publishDispatch('disparo-1');

      expect(published.map(({ userId }) => userId).sort()).toEqual([ANA, BRUNO].sort());
    });
  });

  describe('markAllAsRead e markAsUnread', () => {
    it('CA4: marca as não lidas do usuário e devolve os ids, sem tocar nas de outro', async () => {
      const unread = [repository.seed({ userId: ANA }), repository.seed({ userId: ANA })];
      repository.seed({ userId: ANA, isRead: true });
      const ofBruno = repository.seed({ userId: BRUNO });

      const { ids } = await service.markAllAsRead(ANA);

      expect(ids).toEqual(unread.map(({ id }) => id));
      expect((await service.list(ANA, query())).counts.UNREAD).toBe(0);
      expect(ofBruno.isRead).toBe(false);
    });

    it('CA10: desfazer volta a não lidas só as recém-marcadas, e a que já estava lida continua lida', async () => {
      repository.seed({ userId: ANA });
      repository.seed({ userId: ANA });
      const alreadyRead = repository.seed({ userId: ANA, isRead: true });
      const { ids } = await service.markAllAsRead(ANA);

      const { updated } = await service.markAsUnread(ANA, ids);

      expect(updated).toBe(2);
      expect(alreadyRead.isRead).toBe(true);
      expect((await service.list(ANA, query())).counts.UNREAD).toBe(2);
    });

    it('CA5: desfazer com o id de outro usuário não muda a notificação dele', async () => {
      const ofBruno = repository.seed({ userId: BRUNO, isRead: true });

      const { updated } = await service.markAsUnread(ANA, [ofBruno.id]);

      expect(updated).toBe(0);
      expect(ofBruno.isRead).toBe(true);
    });
  });

  describe('clearAll', () => {
    it('CA1: tira da central todas as do usuário e diz quantas saíram', async () => {
      Array.from({ length: 4 }, () => repository.seed({ userId: ANA }));
      const ofBruno = repository.seed({ userId: BRUNO });

      const { cleared } = await service.clearAll(ANA);

      expect(cleared).toBe(4);
      expect((await service.list(ANA, query())).items).toHaveLength(0);
      expect((await service.list(BRUNO, query())).items.map(({ id }) => id)).toEqual([
        ofBruno.id,
      ]);
    });

    it('CA3: com a central vazia, nada sai', async () => {
      await expect(service.clearAll(ANA)).resolves.toEqual({ cleared: 0 });
      expect(repository.removed).toHaveLength(0);
    });
  });

  describe('remove', () => {
    it('CA11: tira só aquela notificação da central', async () => {
      const target = repository.seed({ userId: ANA });
      const other = repository.seed({ userId: ANA });

      await service.remove(ANA, target.id);

      expect((await service.list(ANA, query())).items.map(({ id }) => id)).toEqual([other.id]);
    });

    it('CA11: a notificação de outro usuário responde não encontrada e continua na central dele', async () => {
      const ofBruno = repository.seed({ userId: BRUNO });

      await expect(service.remove(ANA, ofBruno.id)).rejects.toBeInstanceOf(
        NotificationNotFoundError,
      );
      expect(repository.records).toContain(ofBruno);
    });
  });

  describe('notifyNewMessage', () => {
    const fromBruno = (content: string, conversationId = 'c-1') => ({
      recipientId: ANA,
      conversationId,
      author: { name: 'Bruno', username: 'bruno' },
      content,
    });
    const newMessagesOf = (userId: string) =>
      repository.records.filter(
        (record) => record.userId === userId && record.type === 'NEW_MESSAGE',
      );

    it('CA16: duas mensagens seguidas da mesma conversa geram uma notificação só, com o trecho da primeira', async () => {
      await service.notifyNewMessage(fromBruno('Primeira'));
      await service.notifyNewMessage(fromBruno('Segunda'));

      expect(newMessagesOf(ANA)).toHaveLength(1);
      expect(newMessagesOf(ANA)[0]).toMatchObject({
        title: '@bruno',
        message: 'Primeira',
        referenceLink: '/mensagens?conversa=c-1',
      });
      expect(published).toHaveLength(1);
    });

    it('CA16: depois de lida, a próxima mensagem gera outra notificação', async () => {
      await service.notifyNewMessage(fromBruno('Primeira'));
      const [first] = newMessagesOf(ANA);
      await service.markAsRead(ANA, first?.id ?? '');

      await service.notifyNewMessage(fromBruno('Terceira'));

      expect(newMessagesOf(ANA)).toHaveLength(2);
    });

    it('outra conversa gera a própria notificação', async () => {
      await service.notifyNewMessage(fromBruno('Oi'));
      await service.notifyNewMessage(fromBruno('Oi', 'c-2'));

      expect(newMessagesOf(ANA)).toHaveLength(2);
    });

    it('falha ao gravar a notificação vai para o log e não rejeita o envio da mensagem', async () => {
      repository.createUnlessUnread = () => Promise.reject(new Error('banco fora'));

      await expect(service.notifyNewMessage(fromBruno('Oi'))).resolves.toBeUndefined();

      expect(published).toHaveLength(0);
      expect(logged).toEqual([
        expect.objectContaining({
          message: 'Falha ao notificar a mensagem nova',
          details: expect.objectContaining({ conversationId: 'c-1' }) as object,
        }),
      ]);
    });

    it('CA23: com mensagens diretas desligadas no site, nada é gravado nem publicado', async () => {
      blockedInApp.add(`${ANA}:NEW_MESSAGE`);

      await service.notifyNewMessage(fromBruno('Oi'));

      expect(newMessagesOf(ANA)).toHaveLength(0);
      expect(published).toHaveLength(0);
    });
  });
});
