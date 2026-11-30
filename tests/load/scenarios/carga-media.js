// Teste 2 — carga média: 23 leituras + 12 escritas por segundo (34,7 req/s), 15 min.
import { AVERAGE } from '../lib/config.js';
import { constant, options as build } from '../lib/options.js';

export { setup, readIteration, writeIteration, handleSummary } from '../lib/run.js';

export const options = build(constant(AVERAGE, __ENV.DURATION || '15m'));
