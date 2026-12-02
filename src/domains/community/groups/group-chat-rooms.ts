import type { SocketRooms } from '@/lib/socket-emitter';
import { groupRoom, userRoom } from '@/socket/socket-rooms';

export interface GroupChatRooms {
  removeMember(groupId: string, userId: string): void;
  close(groupId: string): void;
}

export interface RoomsLogger {
  error(details: object, message: string): void;
}

export class SocketGroupChatRooms implements GroupChatRooms {
  constructor(
    private readonly rooms: () => SocketRooms,
    private readonly logger: RoomsLogger,
  ) {}

  removeMember(groupId: string, userId: string): void {
    this.leave(userRoom(userId), groupId);
  }

  close(groupId: string): void {
    this.leave(groupRoom(groupId), groupId);
  }

  private leave(sockets: string, groupId: string): void {
    try {
      const left = this.rooms().in(sockets).socketsLeave(groupRoom(groupId));
      Promise.resolve(left).catch((error: unknown) => {
        this.logFailure(error, groupId);
      });
    } catch (error) {
      this.logFailure(error, groupId);
    }
  }

  private logFailure(error: unknown, groupId: string): void {
    this.logger.error({ err: error, groupId }, 'Falha ao tirar os sockets da room do grupo');
  }
}
