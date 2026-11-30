import http from 'k6/http';
import { check, fail } from 'k6';

import { ADMIN_LOGIN, ADMIN_PASSWORD, API, TOKEN_REFRESH_AFTER_MS } from './config.js';

const REFRESH_COOKIE = 'cromocard_refresh';

function refreshTokenFrom(res) {
  const cookie = res.cookies[REFRESH_COOKIE];
  return cookie && cookie.length > 0 ? cookie[0].value : undefined;
}

function sessionFrom(res) {
  return {
    accessToken: res.json('data.accessToken'),
    refreshToken: refreshTokenFrom(res),
    obtainedAt: Date.now(),
  };
}

/**
 * Login da conta de teste. Em hml roda só no setup(): o rate limit é 5/min por IP + login (ADR-049).
 * O cookie do refresh pode vir com Secure; por isso é lido da resposta e reenviado à mão.
 */
export function login(extraHeaders = {}) {
  if (!ADMIN_PASSWORD) fail('Defina LOAD_ADMIN_PASSWORD (senha da conta de teste, do cofre).');

  const res = http.post(
    `${API}/auth/login`,
    JSON.stringify({ login: ADMIN_LOGIN, password: ADMIN_PASSWORD }),
    {
      headers: { 'Content-Type': 'application/json', ...extraHeaders },
      tags: { name: 'auth:login', kind: 'login' },
    },
  );
  if (!check(res, { 'login 200': (r) => r.status === 200 })) {
    fail(`Login falhou: ${res.status} ${res.body}`);
  }
  return sessionFrom(res);
}

/**
 * Renova a sessão de um VU. Cada VU tem a própria cadeia de refresh e usa sempre o último token:
 * reusar um refresh já trocado revoga todas as sessões da conta (rejectReusedToken).
 */
export function refreshIfNeeded(session) {
  if (Date.now() - session.obtainedAt < TOKEN_REFRESH_AFTER_MS) return session;

  const res = http.post(`${API}/auth/refresh`, null, {
    headers: { Cookie: `${REFRESH_COOKIE}=${session.refreshToken}` },
    tags: { name: 'auth:refresh', kind: 'refresh' },
  });
  if (!check(res, { 'refresh 200': (r) => r.status === 200 })) {
    fail(`Refresh falhou: ${res.status} ${res.body}`);
  }
  return sessionFrom(res);
}

export const authHeaders = (session) => ({
  Authorization: `Bearer ${session.accessToken}`,
  'Content-Type': 'application/json',
});
