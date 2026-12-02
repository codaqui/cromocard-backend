import { afterCommit, type Transaction } from '@/lib/transaction';

import {
  type GroupMessageNotificationEvent,
  groupMessageNotifications,
} from './group-message.notification';
import { newMessageNotification, type NewMessageEvent } from './new-message.notification';
import { typesIn } from './notification-types';
import {
  countsOf,
  toNotificationView,
  type NotificationCounts,
  type NotificationView,
} from './notification-view';
import { NotificationNotFoundError } from './notifications.errors';
import type {
  NewNotification,
  NotificationPageQuery,
  NotificationRecord,
  NotificationsRepository,
  UniqueNotification,
} from './notifications.repository';
import type { ListNotificationsQuery, NotificationFilter } from './notifications.validator';

export interface NotificationsPage {
  items: NotificationView[];
  nextCursor: string | null;
  counts: NotificationCounts;
}

export interface NotificationsServiceDeps {
  repository: NotificationsRepository;
  preferences: { allowsInApp(userId: string, type: string): Promise<boolean> };
  publisher: { publish(records: readonly NotificationRecord[]): void };
  logger: { error(details: object, message: string): void };
}

function filterCriteria(filter: NotificationFilter): Partial<NotificationPageQuery> {
  if (filter === 'ALL') return {};
  if (filter === 'UNREAD') return { unreadOnly: true };
  return { types: typesIn(filter) };
}

export class NotificationsService {
  constructor(private readonly deps: NotificationsServiceDeps) {}

  async list(
    userId: string,
    { cursor, limit, filter }: ListNotificationsQuery,
  ): Promise<NotificationsPage> {
    const [page, groups] = await Promise.all([
      this.deps.repository.findPage({ userId, cursor, limit, ...filterCriteria(filter) }),
      this.deps.repository.countByType(userId),
    ]);
    const items = page.slice(0, limit);
    const hasMore = page.length > limit;
    return {
      items: items.map(toNotificationView),
      nextCursor: hasMore ? (items.at(-1)?.id ?? null) : null,
      counts: countsOf(groups),
    };
  }

  async markAsRead(userId: string, id: string): Promise<NotificationView> {
    const record = await this.deps.repository.markAsRead(userId, id);
    if (!record) throw new NotificationNotFoundError();
    return toNotificationView(record);
  }

  async markAllAsRead(userId: string): Promise<{ ids: string[] }> {
    return { ids: await this.deps.repository.markAllAsRead(userId) };
  }

  async markAsUnread(userId: string, ids: readonly string[]): Promise<{ updated: number }> {
    return { updated: await this.deps.repository.markAsUnread(userId, ids) };
  }

  async clearAll(userId: string): Promise<void> {
    await this.deps.repository.clearAll(userId);
  }

  async remove(userId: string, id: string): Promise<void> {
    const removed = await this.deps.repository.remove(userId, id);
    if (!removed) throw new NotificationNotFoundError();
  }

  async notify(notification: NewNotification, tx?: Transaction): Promise<void> {
    const allowed = await this.deps.preferences.allowsInApp(notification.userId, notification.type);
    if (!allowed) return;
    const record = await this.deps.repository.create(notification, tx);
    afterCommit(tx, () => {
      this.deps.publisher.publish([record]);
    });
  }

  /** A mensagem já foi gravada: uma falha aqui vai para o log e não desfaz o envio (ADR-075, item 4). */
  async notifyNewMessage(event: NewMessageEvent): Promise<void> {
    try {
      await this.notifyOnce(newMessageNotification(event));
    } catch (error) {
      this.deps.logger.error(
        { err: error, conversationId: event.conversationId },
        'Falha ao notificar a mensagem nova',
      );
    }
  }

  /** A mensagem do grupo já foi gravada: uma falha aqui vai para o log e não desfaz o envio. */
  async notifyGroupMessage(event: GroupMessageNotificationEvent): Promise<void> {
    for (const notification of groupMessageNotifications(event)) {
      await this.notifyOnce(notification).catch((error: unknown) => {
        this.deps.logger.error(
          { err: error, groupId: event.group.id },
          'Falha ao notificar a mensagem do grupo',
        );
      });
    }
  }

  private async notifyOnce(notification: UniqueNotification): Promise<void> {
    const allowed = await this.deps.preferences.allowsInApp(notification.userId, notification.type);
    if (!allowed) return;
    const record = await this.deps.repository.createUnlessUnread(notification);
    if (record) this.deps.publisher.publish([record]);
  }

  async publishDispatch(globalNotificationId: string): Promise<void> {
    this.deps.publisher.publish(
      await this.deps.repository.findByGlobalNotification(globalNotificationId),
    );
  }
}
