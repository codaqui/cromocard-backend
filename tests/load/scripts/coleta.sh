#!/usr/bin/env bash
# Coleta de métricas do servidor e do banco durante um teste (plano, seção 9). Pare com Ctrl+C.
# Uso: scripts/coleta.sh <pasta-de-resultados> <projeto-compose>   (ex.: results/2026-12-01-replica-pico cromocard-carga)
set -euo pipefail

OUT="${1:?pasta de resultados}"
PROJECT="${2:?projeto do compose}"
mkdir -p "$OUT"

PG="$(docker ps -qf "label=com.docker.compose.project=$PROJECT" -f "label=com.docker.compose.service=postgres")"
CONTAINERS="$(docker ps -qf "label=com.docker.compose.project=$PROJECT" | tr '\n' ' ')"
psql_csv() { docker exec "$PG" sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -AtF, -c "$0"' "$1"; }

pids=()
( while true; do
    docker stats --no-stream --format '{{.Name}},{{.CPUPerc}},{{.MemUsage}},{{.MemPerc}},{{.NetIO}},{{.BlockIO}}' $CONTAINERS \
      | sed "s/^/$(date +%T),/"
    sleep 5
  done >>"$OUT/docker-stats.csv" ) & pids+=($!)

( while true; do
    psql_csv "select now()::time, state, count(*) from pg_stat_activity where datname = current_database() group by state"
    sleep 10
  done >>"$OUT/pg-activity.csv" ) & pids+=($!)

( while true; do
    psql_csv "select now()::time, xact_commit, xact_rollback, blks_read, blks_hit, deadlocks, temp_files from pg_stat_database where datname = current_database()"
    sleep 10
  done >>"$OUT/pg-database.csv" ) & pids+=($!)

if command -v vmstat >/dev/null; then vmstat -t 5 >"$OUT/vmstat.txt" & pids+=($!); fi
if command -v iostat >/dev/null; then iostat -xt 5 >"$OUT/iostat.txt" & pids+=($!); fi

finish() {
  kill "${pids[@]}" 2>/dev/null || true
  psql_csv "select calls, round(mean_exec_time::numeric, 2), round(total_exec_time::numeric, 0), left(query, 200) from pg_stat_statements order by total_exec_time desc limit 25" \
    >"$OUT/pg-statements.csv" 2>/dev/null || true
  psql_csv "select pg_size_pretty(pg_database_size(current_database()))" >"$OUT/pg-size.txt"
  for c in $CONTAINERS; do docker inspect -f '{{.Name}},oom={{.State.OOMKilled}},restarts={{.RestartCount}}' "$c"; done >"$OUT/containers.csv"
  echo "Coleta salva em $OUT"
}
trap finish EXIT
wait
