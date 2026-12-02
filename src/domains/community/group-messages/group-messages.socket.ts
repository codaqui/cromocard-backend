import { withAck } from '@/socket/socket-ack';
import type { AppSocket, AppSocketServer, SocketHandlers } from '@/socket/socket.types';

import type { GroupMessagesService } from './group-messages.service';
import { groupRoomSchema, sendGroupMessageSchema } from './group-messages.validator';

export type GroupChatSocketService = Pick<GroupMessagesService, 'assertCanRead' | 'send'>;

export const groupRoom = (groupId: string) => `group:${groupId}`;

function registerRooms(socket: AppSocket, service: GroupChatSocketService) {
  const userId = socket.data.user.id;
  socket.on(
    'group:join',
    withAck(async (payload: unknown) => {
      const { groupId } = groupRoomSchema.parse(payload);
      await service.assertCanRead({ groupId, userId });
      await socket.join(groupRoom(groupId));
      return { groupId };
    }),
  );
  socket.on(
    'group:leave',
    withAck(async (payload: unknown) => {
      const { groupId } = groupRoomSchema.parse(payload);
      await socket.leave(groupRoom(groupId));
      return { groupId };
    }),
  );
}

function registerMessages(io: AppSocketServer, socket: AppSocket, service: GroupChatSocketService) {
  socket.on(
    'group-message:send',
    withAck(async (payload: unknown) => {
      const message = await service.send(
        socket.data.user.id,
        sendGroupMessageSchema.parse(payload),
      );
      io.to(groupRoom(message.groupId)).emit('group-message:new', message);
      return message;
    }),
  );
}

export function createGroupChatSocketHandlers(service: GroupChatSocketService): SocketHandlers {
  return (io, socket) => {
    registerRooms(socket, service);
    registerMessages(io, socket, service);
  };
}
