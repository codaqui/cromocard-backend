// Ciclo comum a todos os cenários: setup com login único, iterações de leitura e escrita e resumo.
import http from 'k6/http';
import { check, fail } from 'k6';
import exec from 'k6/execution';

import { login, refreshIfNeeded } from './auth.js';
import { loadReferences, read, write } from './catalog.js';
import { BASE_URL, ENVIRONMENT, WRITES_ENABLED } from './config.js';
import { summary } from './summary.js';

export function setup() {
  const health = http.get(`${BASE_URL}/health`, { tags: { name: 'health', kind: 'health' } });
  if (!check(health, { 'health 200': (r) => r.status === 200 }))
    fail(`API fora do ar: ${health.status}`);

  const sessions = createSessions();
  const refs = loadReferences(sessions[0]);
  if (WRITES_ENABLED && refs.loadAlbums.length === 0) {
    fail('Nenhum álbum "carga-": rode data/generate-catalog.sql antes das escritas.');
  }
  return { sessions, refs, runId: Date.now().toString(36).slice(-6), environment: ENVIRONMENT };
}

const totalVUs = () =>
  Object.values(exec.test.options.scenarios).reduce(
    (sum, s) => sum + (s.maxVUs || s.startVUs || 1),
    0,
  );

// Uma cadeia de refresh por VU: reusar um refresh já trocado revoga todas as sessões da conta (ADR-005).
// Os logins são feitos em sequência no setup, para o custo do argon2id não entrar na medição.
// Na réplica, cada um sai de um IP simulado (X-Forwarded-For, TRUST_PROXY=1) por causa do rate limit do login.
// Em hml isso não é permitido: uma sessão só, sem refresh, e testes de no máximo 14 min.
function createSessions() {
  if (ENVIRONMENT === 'hml') return [login()];
  const sessions = [];
  for (let i = 0; i < totalVUs(); i++) {
    sessions.push(login({ 'X-Forwarded-For': `10.200.${Math.floor(i / 250)}.${1 + (i % 250)}` }));
  }
  return sessions;
}

let session;

function current(data) {
  session = session || data.sessions[(exec.vu.idInTest - 1) % data.sessions.length];
  if (ENVIRONMENT !== 'hml') session = refreshIfNeeded(session);
  return session;
}

export function readIteration(data) {
  read(current(data), data.refs);
}

export function writeIteration(data) {
  write(current(data), data.refs, data.runId);
}

export const handleSummary = summary;
