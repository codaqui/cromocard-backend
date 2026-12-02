import { NEW_MESSAGE_EXCERPT_LENGTH } from './new-message.notification';
import type { UniqueNotification } from './notifications.repository';

export interface GroupMessageNotificationEvent {
  group: { id: string; name: string };
  message: { content: string | null; author: { name: string; username: string | null } };
  recipientIds: string[];
}

const excerptOf = (content: string) =>
  content.length > NEW_MESSAGE_EXCERPT_LENGTH
    ? `${content.slice(0, NEW_MESSAGE_EXCERPT_LENGTH - 1).trimEnd()}…`
    : content;

export function groupMessageNotifications({
  group,
  message,
  recipientIds,
}: GroupMessageNotificationEvent): UniqueNotification[] {
  const author = `@${message.author.username ?? message.author.name}`;
  return recipientIds.map((userId) => ({
    userId,
    type: 'GROUP_MESSAGE',
    title: group.name,
    message: excerptOf(`${author}: ${message.content ?? ''}`),
    referenceLink: `/comunidades/${group.id}`,
  }));
}
