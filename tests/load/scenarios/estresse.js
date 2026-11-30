// Teste 4 — estresse: degraus de 1×, 1,5×, 2×, 3× e 4× o pico (105 a 420 req/s), 3 min cada.
// Em hml, pare na primeira meta violada (a parada automática cobre os casos graves).
import { PEAK } from '../lib/config.js';
import { options as build, ramping } from '../lib/options.js';

export { setup, readIteration, writeIteration, handleSummary } from '../lib/run.js';

const step = (factor) => [
  { target: Math.round(PEAK.reads * factor), duration: '10s' },
  { target: Math.round(PEAK.reads * factor), duration: '3m' },
];

export const options = build(ramping(PEAK.reads, [1, 1.5, 2, 3, 4].flatMap(step)), {
  stress: true,
});
