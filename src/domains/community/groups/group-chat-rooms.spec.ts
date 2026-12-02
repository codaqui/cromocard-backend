import { describe, expect, it } from 'vitest';

import type { SocketRooms } from '@/lib/socket-emitter';

import { SocketGroupChatRooms } from './group-chat-rooms';

function recordingRooms(outcome: () => unknown = () => undefined) {
  const calls: { sockets: string | string[]; room: string | string[] }[] = [];
  const rooms: SocketRooms = {
    in: (sockets) => ({
      socketsLeave: (room) => {
        calls.push({ sockets, room });
        return outcome();
      },
    }),
  };
  return { calls, rooms };
}

function recordingLogger() {
  const errors: { details: object; message: string }[] = [];
  return {
    errors,
    logger: { error: (details: object, message: string) => errors.push({ details, message }) },
  };
}

describe('SocketGroupChatRooms', () => {
  it('CCD043 CA5: tira os sockets do membro removido da room do grupo', () => {
    const { calls, rooms } = recordingRooms();

    new SocketGroupChatRooms(() => rooms, recordingLogger().logger).removeMember('g1', 'ana');

    expect(calls).toEqual([{ sockets: 'user:ana', room: 'group:g1' }]);
  });

  it('CCD043 CA8: no grupo excluído, todos os sockets saem da room', () => {
    const { calls, rooms } = recordingRooms();

    new SocketGroupChatRooms(() => rooms, recordingLogger().logger).close('g1');

    expect(calls).toEqual([{ sockets: 'group:g1', room: 'group:g1' }]);
  });

  it('registra no log a falha do pg_notify sem derrubar a ação', async () => {
    const { rooms } = recordingRooms(() => Promise.reject(new Error('pg_notify falhou')));
    const { errors, logger } = recordingLogger();

    new SocketGroupChatRooms(() => rooms, logger).removeMember('g1', 'ana');
    await new Promise((resolve) => setImmediate(resolve));

    expect(errors).toEqual([
      {
        details: { err: new Error('pg_notify falhou'), groupId: 'g1' },
        message: 'Falha ao tirar os sockets da room do grupo',
      },
    ]);
  });

  it('registra no log o erro síncrono do emitter', () => {
    const { errors, logger } = recordingLogger();
    const broken = (): SocketRooms => {
      throw new Error('sem emitter');
    };

    new SocketGroupChatRooms(broken, logger).close('g1');

    expect(errors.map(({ message }) => message)).toEqual([
      'Falha ao tirar os sockets da room do grupo',
    ]);
  });
});
