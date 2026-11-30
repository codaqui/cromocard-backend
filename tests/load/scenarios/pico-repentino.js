// Teste 5 — pico repentino: da média (34,7 req/s) a 2× o pico (210 req/s) em 10 s, 1 min lá, e volta à média por 3 min.
import { AVERAGE, PEAK } from '../lib/config.js';
import { options as build, ramping } from '../lib/options.js';

export { setup, readIteration, writeIteration, handleSummary } from '../lib/run.js';

const avg = AVERAGE.reads;
const spike = PEAK.reads * 2;

export const options = build(
  ramping(avg, [
    { target: avg, duration: '30s' },
    { target: spike, duration: '10s' },
    { target: spike, duration: '1m' },
    { target: avg, duration: '10s' },
    { target: avg, duration: '3m' },
  ]),
  { stress: true },
);
