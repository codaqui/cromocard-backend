#!/usr/bin/env bash
# Roda um cenário na réplica (ou na 2b) com a coleta em paralelo.
# Sai com o código do k6 (diferente de 0 quando uma meta reprova ou a parada automática age).
# Uso: [RESTORE_DUMP=tests/load/results/replica-base.dump] LOAD_ADMIN_PASSWORD=... tests/load/scripts/rodar.sh <cenario> [projeto] [ambiente] [cpus] [memoria]
set -euo pipefail
T="${1:?cenário, ex.: carga-pico}"
PROJECT="${2:-cromocard-carga}"
ENVIRONMENT="${3:-replica}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/results/$(date +%F-%H%M)-$ENVIRONMENT-$T"
mkdir -p "$OUT"

if [ -n "${RESTORE_DUMP:-}" ]; then
  PG="$(docker ps -qf "label=com.docker.compose.project=$PROJECT" -f "label=com.docker.compose.service=postgres")"
  echo "Restaurando $RESTORE_DUMP..."
  docker exec -i "$PG" sh -c 'pg_restore --clean --if-exists --no-owner -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < "$RESTORE_DUMP"
  docker exec "$PG" sh -c 'psql -qU "$POSTGRES_USER" -d "$POSTGRES_DB" -c "vacuum analyze" -c "select pg_stat_statements_reset()" -c "select pg_stat_reset()"' >/dev/null
fi

bash "$ROOT/scripts/coleta.sh" "$OUT" "$PROJECT" &
COLETA=$!
trap 'kill $COLETA 2>/dev/null; wait $COLETA 2>/dev/null || true' EXIT

RC=0
MSYS_NO_PATHCONV=1 docker run --rm --network "${PROJECT}_carga" --cpus "${4:-2}" --memory "${5:-1g}" \
  -e BASE_URL=http://api:3000 -e LOAD_ADMIN_LOGIN -e LOAD_ADMIN_PASSWORD -e DURATION \
  -e ENVIRONMENT="$ENVIRONMENT" -e TEST_NAME="$T" -e RESULTS_DIR=/results \
  -e K6_WEB_DASHBOARD=true -e K6_WEB_DASHBOARD_EXPORT=/results/report.html \
  -v "$ROOT:/scripts:ro" -v "$OUT:/results" \
  grafana/k6:2.4.0 run --out csv=/results/raw.csv.gz "/scripts/scenarios/$T.js" || RC=$?
[ "$RC" -eq 0 ] || echo "k6 saiu com código $RC (meta reprovada ou parada automática)"
echo "Resultados: $OUT"
exit "$RC"
