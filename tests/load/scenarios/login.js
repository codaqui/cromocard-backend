// Teste 8 — login sob pressão: de 1 a 30 logins simultâneos (argon2id, ~64 MiB por hash). Só réplica.
// Cada VU usa um X-Forwarded-For próprio para simular clientes diferentes (TRUST_PROXY=1). Nunca em hml.
import exec from 'k6/execution';
import { fail } from 'k6';

import { login } from '../lib/auth.js';
import { ENVIRONMENT } from '../lib/config.js';
import { options as build } from '../lib/options.js';

export { handleSummary } from '../lib/run.js';

export function setup() {
  if (ENVIRONMENT === 'hml') fail('O teste de login só roda na réplica.');
}

export const options = build(
  {
    login: {
      executor: 'ramping-vus',
      startVUs: 1,
      stages: [
        { target: 5, duration: '2m' },
        { target: 15, duration: '3m' },
        { target: 30, duration: '3m' },
        { target: 0, duration: '1m' },
      ],
    },
  },
  { stress: true },
);

export default function () {
  const vu = exec.vu.idInTest;
  login({
    'X-Forwarded-For': `10.${Math.floor(vu / 250)}.${vu % 250}.${exec.vu.iterationInScenario % 250}`,
  });
}
