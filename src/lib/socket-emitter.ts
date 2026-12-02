import { createAdapter } from '@socket.io/postgres-adapter';
import pg from 'pg';

import { env } from '@/config/env';
import { logger } from '@/config/logger';

export interface RoomEmitter {
  emit(event: string, ...args: unknown[]): unknown;
}

export interface SocketEmitter {
  to(room: string | string[]): RoomEmitter;
}

export interface RoomSockets {
  socketsLeave(room: string | string[]): unknown;
}

export interface SocketRooms {
  in(room: string | string[]): RoomSockets;
}

export type RealtimeEmitter = SocketEmitter & SocketRooms;

export interface NotifyClient {
  query(text: string, values: unknown[]): Promise<unknown>;
}

const NAMESPACE = '/';
const CHANNEL = `socket.io#${NAMESPACE}`;
const EMITTER_UID = 'emitter';
const BROADCAST = 3;
const SOCKETS_LEAVE = 5;
const EVENT_PACKET = 2;
const MAX_PAYLOAD_BYTES = 8000;
const EMITTER_POOL_SIZE = 2;

const roomsOf = (room: string | string[]) => (Array.isArray(room) ? room : [room]);

export class PostgresSocketEmitter implements SocketEmitter, SocketRooms {
  constructor(private readonly client: NotifyClient) {}

  to(room: string | string[]): RoomEmitter {
    const rooms = roomsOf(room);
    return { emit: (event, ...args) => this.broadcast(rooms, [event, ...args]) };
  }

  in(room: string | string[]): RoomSockets {
    const opts = { rooms: roomsOf(room), except: [] };
    return {
      socketsLeave: (leave) => this.publish(SOCKETS_LEAVE, { opts, rooms: roomsOf(leave) }),
    };
  }

  private broadcast(rooms: string[], data: unknown[]): Promise<unknown> {
    const packet = { type: EVENT_PACKET, data, nsp: NAMESPACE };
    return this.publish(BROADCAST, { packet, opts: { rooms, except: [] } });
  }

  private publish(type: number, data: object): Promise<unknown> {
    const payload = JSON.stringify({ uid: EMITTER_UID, nsp: NAMESPACE, type, data });
    if (Buffer.byteLength(payload) > MAX_PAYLOAD_BYTES) {
      return Promise.reject(new Error('Evento grande demais para o pg_notify'));
    }
    return this.client.query('SELECT pg_notify($1, $2)', [CHANNEL, payload]);
  }
}

/**
 * Pool do tempo real (ADR-075). O ouvinte de `error` é obrigatório: sem ele, um cliente ocioso que
 * perde a conexão (restart do PostgreSQL, rede) vira exceção não tratada e derruba o processo.
 */
export function createNotifyPool(max?: number): pg.Pool {
  const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max });
  pool.on('error', (error) => {
    logger.error({ err: error }, 'Conexão do PostgreSQL do tempo real caiu');
  });
  return pool;
}

let emitter: RealtimeEmitter | null = null;
let emitterPool: pg.Pool | null = null;

/** No `ws`, quem emite é o próprio `io`, sem passar pelo banco (ADR-075, item 2). */
export function useSocketEmitter(server: RealtimeEmitter): void {
  emitter = server;
}

/** Na `api`, o emitter faz `pg_notify` no formato do adapter (ADR-075, item 1). */
export function socketEmitter(): RealtimeEmitter {
  if (!emitter) {
    emitterPool = createNotifyPool(EMITTER_POOL_SIZE);
    emitter = new PostgresSocketEmitter(emitterPool);
  }
  return emitter;
}

/** Fecha o pool do emitter, se ele foi aberto, no desligamento do processo. */
export async function closeSocketEmitter(): Promise<void> {
  const pool = emitterPool;
  emitter = null;
  emitterPool = null;
  await pool?.end();
}

export function createPostgresAdapter(pool: pg.Pool): ReturnType<typeof createAdapter> {
  return createAdapter(pool, {
    errorHandler: (error) => {
      logger.error({ err: error }, 'Falha no adapter do Socket.IO');
    },
  });
}
