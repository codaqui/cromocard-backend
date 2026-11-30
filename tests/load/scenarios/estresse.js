// Teste 4 — estresse: degraus de 1×, 1,5×, 2×, 3× e 4× o pico (105 a 420 req/s), 3 min cada.
// Em hml, pare na primeira meta violada (a parada automática cobre os casos graves). Lá o degrau de 4× fica de fora,
// para o teste caber nos 14 min do token sem refresh (4 × 3 min 10 s = 12 min 40 s).
import { ENVIRONMENT, PEAK } from '../lib/config.js';
import { options as build, ramping } from '../lib/options.js';

export { setup, readIteration, writeIteration, handleSummary } from '../lib/run.js';

const step = (factor) => [
  { target: Math.round(PEAK.reads * factor), duration: '10s' },
  { target: Math.round(PEAK.reads * factor), duration: '3m' },
];

const factors = ENVIRONMENT === 'hml' ? [1, 1.5, 2, 3] : [1, 1.5, 2, 3, 4];

export const options = build(ramping(PEAK.reads, factors.flatMap(step)), {
  stress: true,
});
