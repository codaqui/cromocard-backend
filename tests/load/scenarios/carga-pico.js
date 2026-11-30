// Teste 3 — carga de pico: 70 leituras + 35 escritas por segundo (105 req/s), 15 min. É a meta do ADR-065.
import { PEAK } from '../lib/config.js';
import { constant, options as build } from '../lib/options.js';

export { setup, readIteration, writeIteration, handleSummary } from '../lib/run.js';

export const options = build(constant(PEAK, __ENV.DURATION || '15m'));
