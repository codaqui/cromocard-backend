import { logger } from '@/config/logger';

import { ZipCodeUnavailableError } from './zip-code.errors';

export const ZIP_CODE_TIMEOUT_MS = 5_000;
const NOT_FOUND = 404;

export interface ZipCodeHttpResponse {
  found: boolean;
  body: unknown;
}

function unavailable(provider: string, reason: string, status?: number): ZipCodeUnavailableError {
  logger.warn({ provider, reason, status }, 'Falha na busca de CEP');
  return new ZipCodeUnavailableError();
}

export async function fetchZipCodeJson(
  provider: string,
  url: string,
  fetchImpl: typeof fetch,
): Promise<ZipCodeHttpResponse> {
  const response = await fetchImpl(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(ZIP_CODE_TIMEOUT_MS),
  }).catch(() => {
    throw unavailable(provider, 'rede ou tempo esgotado');
  });
  if (response.status === NOT_FOUND) return { found: false, body: null };
  if (!response.ok) throw unavailable(provider, 'resposta de erro', response.status);
  const body: unknown = await response.json().catch((): never => {
    throw unavailable(provider, 'corpo não é JSON');
  });
  return { found: true, body };
}

export function formatZipCode(digits: string): string {
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}

export function digitsOf(zipCode: string): string {
  return zipCode.replace(/\D/g, '');
}
