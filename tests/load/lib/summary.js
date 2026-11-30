// Gera summary.json e summary.md na pasta de resultados (RESULTS_DIR), além do resumo no terminal.
import { textSummary } from 'https://jslib.k6.io/k6-summary/0.1.0/index.js';

import { ENVIRONMENT } from './config.js';

const ms = (v) => (v === undefined ? '—' : `${Math.round(v)} ms`);

function routeRows(metrics) {
  return Object.keys(metrics)
    .filter((key) => key.startsWith('http_req_duration{name:'))
    .sort()
    .map((key) => {
      const v = metrics[key].values;
      return `| ${key.slice(23, -1)} | ${ms(v.med)} | ${ms(v['p(95)'])} | ${ms(v['p(99)'])} | ${ms(v.max)} |`;
    });
}

function thresholdRows(metrics) {
  return Object.entries(metrics).flatMap(([name, metric]) =>
    Object.entries(metric.thresholds || {}).map(
      ([rule, result]) => `| \`${name}\` | \`${rule}\` | ${result.ok ? '✅' : '❌'} |`,
    ),
  );
}

function headerLines(m) {
  const rate = (name) => (m[name] ? m[name].values.rate : undefined);
  return [
    `# Resultado — ${__ENV.TEST_NAME || 'teste'} (${ENVIRONMENT})`,
    '',
    `- Data: ${new Date().toISOString()}`,
    `- Requisições: ${m.http_reqs?.values.count} (${rate('http_reqs')?.toFixed(1)} req/s)`,
    `- Erros: ${((rate('http_req_failed') || 0) * 100).toFixed(2)}%`,
    `- Iterações descartadas (fila): ${m.dropped_iterations?.values.count ?? 0}`,
    `- VUs máximos: ${m.vus_max?.values.max}`,
  ];
}

function markdown(data) {
  const m = data.metrics;
  return [
    ...headerLines(m),
    '',
    '## Metas',
    '',
    '| Métrica | Meta | OK |',
    '|---|---|---|',
    ...thresholdRows(m),
    '',
    '## Latência por rota',
    '',
    '| Rota | Mediana | p95 | p99 | Máx. |',
    '|---|---|---|---|---|',
    ...routeRows(m),
    '',
  ].join('\n');
}

export function summary(data) {
  const dir = __ENV.RESULTS_DIR || 'results';
  return {
    stdout: textSummary(data, { indent: ' ', enableColors: true }),
    [`${dir}/summary.json`]: JSON.stringify(data, null, 2),
    [`${dir}/summary.md`]: markdown(data),
  };
}
