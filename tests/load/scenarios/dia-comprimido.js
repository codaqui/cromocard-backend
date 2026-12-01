// Teste 7 — dia comprimido: 1 milhão de escritas + 2 milhões de leituras no ritmo do pico (~8 h). Só réplica.
import { PEAK } from '../lib/config.js';
import { constant, options as build } from '../lib/options.js';

export { setup, readIteration, writeIteration, handleSummary } from '../lib/run.js';

export const options = build(constant(PEAK, __ENV.DURATION || '476m'));
