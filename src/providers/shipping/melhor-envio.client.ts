import { logger } from '@/config/logger';

import { ShippingProviderError } from './shipping.errors';

const USER_AGENT = 'CromoCard';
export const MELHOR_ENVIO_TIMEOUT_MS = 10_000;

export type Pause = (milliseconds: number) => Promise<void>;

export interface MelhorEnvioConfig {
  baseUrl: string;
  token: string;
  webhookSecret?: string;
  fetch?: typeof fetch;
  pause?: Pause;
}

export interface MelhorEnvioRequest {
  path: string;
  method?: 'GET' | 'POST';
  body?: unknown;
  failureMessage?: string;
}

export interface MelhorEnvioReply {
  ok: boolean;
  status: number;
  body: unknown;
}

export function melhorEnvioFailure(reason: string, request: MelhorEnvioRequest, status?: number) {
  logger.warn(
    { provider: 'melhor-envio', path: request.path, reason, status },
    'Falha no Melhor Envio',
  );
  return new ShippingProviderError(request.failureMessage);
}

export class MelhorEnvioClient {
  private readonly fetch: typeof fetch;

  constructor(private readonly config: MelhorEnvioConfig) {
    this.fetch = config.fetch ?? globalThis.fetch;
  }

  async send(request: MelhorEnvioRequest): Promise<MelhorEnvioReply> {
    const response = await this.fetch(`${this.config.baseUrl}${request.path}`, {
      method: request.method ?? 'GET',
      headers: this.headers(),
      body: request.body === undefined ? undefined : JSON.stringify(request.body),
      signal: AbortSignal.timeout(MELHOR_ENVIO_TIMEOUT_MS),
    }).catch(() => {
      throw melhorEnvioFailure('rede ou tempo esgotado', request);
    });
    const body: unknown = await response.json().catch((): never => {
      throw melhorEnvioFailure('corpo não é JSON', request, response.status);
    });
    return { ok: response.ok, status: response.status, body };
  }

  async sendOk(request: MelhorEnvioRequest): Promise<unknown> {
    const reply = await this.send(request);
    if (!reply.ok) throw melhorEnvioFailure('resposta de erro', request, reply.status);
    return reply.body;
  }

  private headers(): Record<string, string> {
    return {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${this.config.token}`,
      'User-Agent': USER_AGENT,
    };
  }
}
