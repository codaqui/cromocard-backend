import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  closeSocketEmitter,
  createNotifyPool,
  createPostgresAdapter,
  PostgresSocketEmitter,
  socketEmitter,
  useSocketEmitter,
} from './socket-emitter';

const { loggedErrors, adapterOptions } = vi.hoisted(() => ({
  loggedErrors: [] as { details: object; message: string }[],
  adapterOptions: [] as { errorHandler?: (error: Error) => void }[],
}));

vi.mock('@/config/logger', () => ({
  logger: {
    error: (details: object, message: string) => loggedErrors.push({ details, message }),
  },
}));

vi.mock('@socket.io/postgres-adapter', () => ({
  createAdapter: (_pool: unknown, options: { errorHandler?: (error: Error) => void }) => {
    adapterOptions.push(options);
    return () => undefined;
  },
}));

afterEach(async () => {
  loggedErrors.length = 0;
  adapterOptions.length = 0;
  await closeSocketEmitter();
});

function recordingClient() {
  const queries: { text: string; values: unknown[] }[] = [];
  return {
    queries,
    client: {
      query: (text: string, values: unknown[]) => {
        queries.push({ text, values });
        return Promise.resolve();
      },
    },
  };
}

describe('PostgresSocketEmitter', () => {
  it('publica no canal do adapter um broadcast com o namespace e as rooms', async () => {
    const { client, queries } = recordingClient();

    await new PostgresSocketEmitter(client).to('user:ana').emit('notification:new', { id: '1' });

    const [query] = queries;
    expect(query?.text).toBe('SELECT pg_notify($1, $2)');
    expect(query?.values[0]).toBe('socket.io#/');
    expect(JSON.parse(String(query?.values[1]))).toEqual({
      uid: 'emitter',
      nsp: '/',
      type: 3,
      data: {
        packet: { type: 2, data: ['notification:new', { id: '1' }], nsp: '/' },
        opts: { rooms: ['user:ana'], except: [] },
      },
    });
  });

  it('aceita várias rooms de uma vez', async () => {
    const { client, queries } = recordingClient();

    await new PostgresSocketEmitter(client).to(['user:ana', 'user:bruno']).emit('evento');

    const payload = JSON.parse(String(queries[0]?.values[1])) as {
      data: { opts: { rooms: string[] } };
    };
    expect(payload.data.opts.rooms).toEqual(['user:ana', 'user:bruno']);
  });

  it('tira os sockets das rooms com o SOCKETS_LEAVE do adapter', async () => {
    const { client, queries } = recordingClient();

    await new PostgresSocketEmitter(client).in('user:ana').socketsLeave('group:g1');

    expect(JSON.parse(String(queries[0]?.values[1]))).toEqual({
      uid: 'emitter',
      nsp: '/',
      type: 5,
      data: { opts: { rooms: ['user:ana'], except: [] }, rooms: ['group:g1'] },
    });
  });

  it('recusa evento acima do limite do pg_notify, sem consultar o banco', async () => {
    const { client, queries } = recordingClient();

    await expect(
      new PostgresSocketEmitter(client).to('user:ana').emit('evento', 'x'.repeat(9000)),
    ).rejects.toThrow('Evento grande demais para o pg_notify');
    expect(queries).toHaveLength(0);
  });
});

describe('createNotifyPool', () => {
  it('registra a queda de uma conexão ociosa no log em vez de derrubar o processo (ADR-075, item 4)', async () => {
    const pool = createNotifyPool(1);

    expect(() => pool.emit('error', new Error('conexão encerrada'))).not.toThrow();

    expect(loggedErrors).toEqual([
      expect.objectContaining({ message: 'Conexão do PostgreSQL do tempo real caiu' }),
    ]);
    await pool.end();
  });
});

describe('socketEmitter', () => {
  it('na api, publica pelo pg_notify', () => {
    expect(socketEmitter()).toBeInstanceOf(PostgresSocketEmitter);
  });

  it('no ws, usa o próprio io registrado, sem abrir pool (ADR-075, item 2)', () => {
    const io = { to: () => ({ emit: () => true }), in: () => ({ socketsLeave: () => undefined }) };

    useSocketEmitter(io);

    expect(socketEmitter()).toBe(io);
  });

  it('volta a criar o emitter do pg_notify depois de fechado', async () => {
    useSocketEmitter({
      to: () => ({ emit: () => true }),
      in: () => ({ socketsLeave: () => undefined }),
    });

    await closeSocketEmitter();

    expect(socketEmitter()).toBeInstanceOf(PostgresSocketEmitter);
  });
});

describe('createPostgresAdapter', () => {
  it('manda as falhas do adapter para o log (ADR-075, item 4)', () => {
    const pool = createNotifyPool();

    createPostgresAdapter(pool);
    adapterOptions[0]?.errorHandler?.(new Error('falha no LISTEN'));

    expect(loggedErrors).toEqual([
      expect.objectContaining({ message: 'Falha no adapter do Socket.IO' }),
    ]);
    void pool.end();
  });
});
