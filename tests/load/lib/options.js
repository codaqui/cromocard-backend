// Metas da seção 5 do plano e montagem dos cenários de leitura e escrita.
import { WRITES_ENABLED } from './config.js';

const ABORT = { abortOnFail: true, delayAbortEval: '30s' };

const NORMAL = {
  http_req_failed: ['rate<0.01', { threshold: 'rate<0.10', ...ABORT }],
  'http_req_duration{kind:read}': [
    'p(95)<500',
    'p(99)<1000',
    { threshold: 'p(95)<3000', ...ABORT },
  ],
  'http_req_duration{kind:write}': ['p(95)<800'],
  'http_req_duration{kind:login}': ['p(95)<1500'],
  checks: ['rate>0.99'],
  dropped_iterations: ['count==0'],
};

const STRESS = {
  http_req_failed: ['rate<0.05', { threshold: 'rate<0.10', ...ABORT }],
  'http_req_duration{kind:read}': [
    'p(95)<1500',
    'p(99)<3000',
    { threshold: 'p(95)<3000', ...ABORT },
  ],
  'http_req_duration{kind:write}': ['p(95)<2000'],
  'http_req_duration{kind:login}': ['p(95)<3000'],
  checks: ['rate>0.95'],
};

const vus = (rate) => ({
  preAllocatedVUs: Math.max(5, Math.ceil(rate / 2)),
  maxVUs: Math.max(20, rate),
});

/** Vazão constante: { reads, writes } por segundo, durante `duration`. */
export function constant({ reads, writes }, duration) {
  const scenarios = {
    reads: {
      executor: 'constant-arrival-rate',
      exec: 'readIteration',
      rate: reads,
      timeUnit: '1s',
      duration,
      ...vus(reads),
    },
  };
  if (WRITES_ENABLED && writes > 0) {
    scenarios.writes = {
      executor: 'constant-arrival-rate',
      exec: 'writeIteration',
      rate: writes,
      timeUnit: '1s',
      duration,
      ...vus(writes),
    };
  }
  return scenarios;
}

/** Vazão em degraus ou rampa: stages com { target, duration } para leitura; escrita = metade da leitura. */
export function ramping(startReads, readStages) {
  const max = Math.max(...readStages.map((s) => s.target));
  const scenarios = {
    reads: {
      executor: 'ramping-arrival-rate',
      exec: 'readIteration',
      startRate: startReads,
      timeUnit: '1s',
      stages: readStages,
      ...vus(max),
    },
  };
  if (WRITES_ENABLED) {
    const half = (n) => Math.max(1, Math.round(n / 2));
    scenarios.writes = {
      executor: 'ramping-arrival-rate',
      exec: 'writeIteration',
      startRate: half(startReads),
      timeUnit: '1s',
      stages: readStages.map((s) => ({ ...s, target: half(s.target) })),
      ...vus(half(max)),
    };
  }
  return scenarios;
}

const ROUTES = [
  'catalog:list-cards',
  'catalog:list-albums',
  'catalog:list-categories',
  'catalog:rarities',
  'catalog:languages',
  'dashboard:summary',
  'dashboard:recent-sellers',
  'settings:public',
  'catalog:create-card',
  'catalog:update-card',
  'catalog:delete-card',
  'auth:login',
  'auth:refresh',
];

// Uma meta neutra por rota faz o k6 calcular a latência de cada uma no resumo.
const perRoute = Object.fromEntries(
  ROUTES.map((name) => [`http_req_duration{name:${name}}`, ['max>=0']]),
);

export function options(scenarios, { stress = false, extra = {} } = {}) {
  return {
    scenarios,
    thresholds: { ...perRoute, ...(stress ? STRESS : NORMAL), ...extra },
    summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
    setupTimeout: '10m',
  };
}
