import type { PrismaClient } from '@/generated/prisma/client';
import type { Transaction } from '@/lib/transaction';
import { notDeleted } from '@/shared/utils/soft-delete';

import type { NotificationType } from './notification-types';

export interface NewNotification {
  userId: string;
  title: string;
  message: string;
  type: NotificationType;
  referenceLink?: string;
}

export type UniqueNotification = NewNotification & { referenceLink: string };

export interface NotificationRecord {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: string;
  referenceLink: string | null;
  isRead: boolean;
  createdAt: Date;
}

export interface NotificationPageQuery {
  userId: string;
  limit: number;
  cursor?: string;
  types?: readonly string[];
  unreadOnly?: boolean;
}

export interface TypeReadCount {
  type: string;
  isRead: boolean;
  count: number;
}

export interface NotificationsRepository {
  create(notification: NewNotification, tx?: Transaction): Promise<NotificationRecord>;
  findPage(query: NotificationPageQuery): Promise<NotificationRecord[]>;
  countByType(userId: string): Promise<TypeReadCount[]>;
  markAsRead(userId: string, id: string): Promise<NotificationRecord | null>;
  markAllAsRead(userId: string): Promise<string[]>;
  markAsUnread(userId: string, ids: readonly string[]): Promise<number>;
  clearAll(userId: string): Promise<number>;
  remove(userId: string, id: string): Promise<boolean>;
  findByGlobalNotification(globalNotificationId: string): Promise<NotificationRecord[]>;
  /** Grava só se não houver uma não lida do mesmo tipo e link; devolve `null` quando já havia. */
  createUnlessUnread(notification: UniqueNotification): Promise<NotificationRecord | null>;
}

const NOTIFICATION_SELECT = {
  id: true,
  userId: true,
  title: true,
  message: true,
  type: true,
  referenceLink: true,
  isRead: true,
  createdAt: true,
} as const;

function pageWhere({ userId, types, unreadOnly }: NotificationPageQuery) {
  return {
    userId,
    ...notDeleted,
    ...(types && { type: { in: [...types] } }),
    ...(unreadOnly && { isRead: false }),
  };
}

export class PrismaNotificationsRepository implements NotificationsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  create(notification: NewNotification, tx?: Transaction): Promise<NotificationRecord> {
    return (tx ?? this.prisma).notification.create({
      data: notification,
      select: NOTIFICATION_SELECT,
    });
  }

  findPage(query: NotificationPageQuery): Promise<NotificationRecord[]> {
    return this.prisma.notification.findMany({
      where: pageWhere(query),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      ...(query.cursor && { cursor: { id: query.cursor }, skip: 1 }),
      select: NOTIFICATION_SELECT,
    });
  }

  async countByType(userId: string): Promise<TypeReadCount[]> {
    const groups = await this.prisma.notification.groupBy({
      by: ['type', 'isRead'],
      where: { userId, ...notDeleted },
      _count: { _all: true },
    });
    return groups.map(({ type, isRead, _count }) => ({ type, isRead, count: _count._all }));
  }

  async markAsRead(userId: string, id: string): Promise<NotificationRecord | null> {
    const { count } = await this.prisma.notification.updateMany({
      where: { id, userId, ...notDeleted },
      data: { isRead: true },
    });
    if (count === 0) return null;
    return this.prisma.notification.findUniqueOrThrow({
      where: { id },
      select: NOTIFICATION_SELECT,
    });
  }

  async markAllAsRead(userId: string): Promise<string[]> {
    const updated = await this.prisma.notification.updateManyAndReturn({
      where: { userId, isRead: false, ...notDeleted },
      data: { isRead: true },
      select: { id: true },
    });
    return updated.map(({ id }) => id);
  }

  async markAsUnread(userId: string, ids: readonly string[]): Promise<number> {
    const { count } = await this.prisma.notification.updateMany({
      where: { id: { in: [...ids] }, userId, isRead: true, ...notDeleted },
      data: { isRead: false },
    });
    return count;
  }

  async clearAll(userId: string): Promise<number> {
    const { count } = await this.prisma.notification.updateMany({
      where: { userId, ...notDeleted },
      data: { deletedAt: new Date() },
    });
    return count;
  }

  async remove(userId: string, id: string): Promise<boolean> {
    const { count } = await this.prisma.notification.updateMany({
      where: { id, userId, ...notDeleted },
      data: { deletedAt: new Date() },
    });
    return count > 0;
  }

  findByGlobalNotification(globalNotificationId: string): Promise<NotificationRecord[]> {
    return this.prisma.notification.findMany({
      where: { globalNotificationId, ...notDeleted },
      select: NOTIFICATION_SELECT,
    });
  }

  /**
   * A trava por usuário, tipo e link serializa duas mensagens que chegam juntas (duas abas, quem digita
   * rápido): a segunda só lê depois que a primeira gravou, e o CA16 continua valendo.
   */
  createUnlessUnread(notification: UniqueNotification): Promise<NotificationRecord | null> {
    const { userId, type, referenceLink } = notification;
    const lockKey = `${userId}:${type}:${referenceLink}`;
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
      const unread = await tx.notification.findFirst({
        where: { userId, type, referenceLink, isRead: false, ...notDeleted },
        select: { id: true },
      });
      if (unread) return null;
      return tx.notification.create({ data: notification, select: NOTIFICATION_SELECT });
    });
  }
}
