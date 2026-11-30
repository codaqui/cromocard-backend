// Teste 1 — fumaça: 1 leitura + 1 escrita por segundo, 1 min. Os scripts e as metas funcionam?
import { constant, options as build } from '../lib/options.js';

export { setup, readIteration, writeIteration, handleSummary } from '../lib/run.js';

export const options = build(constant({ reads: 1, writes: 1 }, '1m'));
