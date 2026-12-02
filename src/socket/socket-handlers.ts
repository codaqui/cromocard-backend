import { chatSocketHandlers } from '@/domains/chat/chat.module';
import { groupChatSocketHandlers } from '@/domains/community/group-messages/group-messages.module';

import type { SocketHandlers } from './socket.types';

export const socketHandlers: readonly SocketHandlers[] = [
  chatSocketHandlers,
  groupChatSocketHandlers,
];
