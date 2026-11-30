// Teste 6 — ponto de ruptura: rampa de 35 a 600 req/s em 20 min, parando com 5% de erros. Só réplica e fase 2b.
import { options as build, ramping } from '../lib/options.js';

export { setup, readIteration, writeIteration, handleSummary } from '../lib/run.js';

export const options = build(ramping(23, [{ target: 400, duration: '20m' }]), {
  stress: true,
  extra: {
    http_req_failed: [{ threshold: 'rate<0.05', abortOnFail: true, delayAbortEval: '30s' }],
  },
});
