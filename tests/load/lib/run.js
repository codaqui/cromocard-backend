// Ciclo comum a todos os cenários: setup com login único, iterações de leitura e escrita e resumo.
import http from 'k6/http';
import { check, fail } from 'k6';
import exec from 'k6/execution';

import { login, refreshIfNeeded } from './auth.js';
import { loadReferences, read, write } from './catalog.js';
import { BASE_URL, ENVIRONMENT, WRITES_ENABLED } from './config.js';
import { summary } from './summary.js';

// Em hml não há refresh (uma sessão só) e o access token dura 900 s: o teste precisa acabar antes.
const HML_MAX_SECONDS = 14 * 60;
const UNIT_SECONDS = { ms: 0.001, s: 1, m: 60, h: 3600 };

const seconds = (duration) =>
  [...String(duration).matchAll(/(\d+(?:\.\d+)?)(ms|h|m|s)/g)].reduce(
    (sum, [, value, unit]) => sum + Number(value) * UNIT_SECONDS[unit],
    0,
  );

const scenarioSeconds = (scenario) =>
  scenario.duration
    ? seconds(scenario.duration)
    : (scenario.stages || []).reduce((sum, stage) => sum + seconds(stage.duration), 0);

function assertHmlLimits() {
  if (ENVIRONMENT !== 'hml') return;
  if (!__ENV.LOAD_ADMIN_LOGIN)
    fail('Em hml, defina LOAD_ADMIN_LOGIN com a conta de teste dedicada.');
  const longest = Math.max(...Object.values(exec.test.options.scenarios).map(scenarioSeconds));
  if (longest > HML_MAX_SECONDS) {
    fail(
      `Em hml o teste precisa durar até 14 min (token de 900 s sem refresh); este dura ${longest} s. Use DURATION.`,
    );
  }
}

export function setup() {
  assertHmlLimits();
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
