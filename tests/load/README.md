# Teste de carga (k6)

Plano, metas e relatório: `docs/Infraestrutura/teste-de-carga.md` no workspace. Decisão: ADR-065.

```
tests/load/
├── compose.carga.yml        override da réplica (fase 1) e do projeto descartável no servidor (fase 2b)
├── carga.env.example        .env da réplica (copie para carga.env, fora do git)
├── data/generate-catalog.sql  ~180 mil cartas, 150 álbuns, 30 categorias e 1.000 usuários, todos "carga-"
├── lib/                     configuração, login e refresh, mistura de requisições, metas e resumo
│   └── vendor/              k6-summary 0.1.0 copiado do jslib.k6.io (o teste não baixa código na hora)
├── scenarios/               um arquivo por teste (1 a 8 da seção 7 do plano)
├── scripts/coleta.sh        docker stats, pg_stat_* , vmstat e iostat durante o teste
└── results/                 saída de cada execução (fora do git)
```

| # | Arquivo | Vazão | Duração | Onde |
|---|---|---|---|---|
| 1 | `fumaca.js` | 1 + 1 req/s | 1 min | todos |
| 2 | `carga-media.js` | 23 + 12 req/s | 15 min | todos (hml só leitura) |
| 3 | `carga-pico.js` | 70 + 35 req/s | 15 min | todos (hml só leitura) |
| 4 | `estresse.js` | 1× a 4× o pico, degraus de 3 min | ~16 min | réplica e 2b; hml até a 1ª meta violada, sem o degrau de 4× |
| 5 | `pico-repentino.js` | média → 2× o pico em 10 s | ~5 min | todos |
| 6 | `ruptura.js` | rampa até 600 req/s | até 20 min | réplica e 2b |
| 7 | `dia-comprimido.js` | 105 req/s | ~8 h | réplica |
| 8 | `login.js` | 1 a 30 logins simultâneos | ~9 min | réplica |

## Variáveis

| Variável | Padrão | Uso |
|---|---|---|
| `BASE_URL` | `http://localhost:3000` | Endereço da API (`http://api:3000` dentro da rede do Compose) |
| `LOAD_ADMIN_LOGIN` | `admin@cromocard.dev` | Conta de administrador **dedicada** ao teste |
| `LOAD_ADMIN_PASSWORD` | — | Senha dessa conta, lida do cofre na hora; nunca em arquivo versionado |
| `WRITES` | `true` | `false` em hml: só leituras |
| `ENVIRONMENT` | `replica` | `replica`, `hml` ou `carga` (fase 2b); vai para o relatório |
| `RESULTS_DIR` | `results` | Pasta onde o `handleSummary` grava `summary.json` e `summary.md` |
| `TEST_NAME` | — | Nome do teste no `summary.md` |
| `DURATION` | do cenário | Encurta os testes 2, 3 e 7 (ex.: `DURATION=2m` para ensaiar) |

## Fase 1 — réplica na máquina da equipe

```bash
cp tests/load/carga.env.example tests/load/carga.env    # e preencha BACKEND_TAG com a tag de hml
C="docker compose -p cromocard-carga --env-file tests/load/carga.env -f infra/docker-compose.yml -f infra/compose.prod.yml -f tests/load/compose.carga.yml"

$C up -d postgres
$C run --rm migrate
DATABASE_URL=postgresql://cromocard:carga0local0replica@127.0.0.1:5433/cromocard npm run db:seed
$C exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < tests/load/data/generate-catalog.sql
$C exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "create extension if not exists pg_stat_statements"'
$C up -d api

# Opcional: dump para recomeçar sempre do mesmo estado
$C exec -T postgres sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > tests/load/results/replica-base.dump
```

Rodar um teste (o k6 em container, na rede da réplica):

```bash
T=carga-pico; OUT=tests/load/results/$(date +%F)-replica-$T; mkdir -p $OUT
bash tests/load/scripts/coleta.sh $OUT cromocard-carga &   # coleta em paralelo
docker run --rm --network cromocard-carga_carga --cpus 2 --memory 1g \
  -e BASE_URL=http://api:3000 -e LOAD_ADMIN_PASSWORD -e ENVIRONMENT=replica -e TEST_NAME=$T \
  -e RESULTS_DIR=/results -e K6_WEB_DASHBOARD=true -e K6_WEB_DASHBOARD_EXPORT=/results/report.html \
  -v "$PWD/tests/load:/scripts:ro" -v "$PWD/$OUT:/results" \
  grafana/k6:2.4.0 run --out csv=/results/raw.csv.gz /scripts/scenarios/$T.js
kill %1                                                    # para a coleta e grava o fechamento
```

No Windows (Git Bash), use `MSYS_NO_PATHCONV=1` antes do `docker run` para os caminhos `/scripts` e `/results`.

Ao terminar: `$C down -v` apaga a réplica.

## Fase 2 — homologação (só leituras)

Janela combinada no grupo, merges congelados na `develop` dos dois apps, backup do dia concluído e longe das 03:00.
Pela VPN, no servidor, com os scripts copiados para `/srv/cromocard/carga`:

```bash
sudo -u deploy docker run --rm --network cromocard-hml_edge --cpus 1 --memory 512m \
  --env-file <(cofre: LOAD_ADMIN_LOGIN e LOAD_ADMIN_PASSWORD da conta de teste de hml) \
  -e BASE_URL=http://api:3000 -e WRITES=false -e ENVIRONMENT=hml -e DURATION=14m -e TEST_NAME=carga-pico -e RESULTS_DIR=/results \
  -e K6_WEB_DASHBOARD=true -e K6_WEB_DASHBOARD_EXPORT=/results/report.html \
  -v /srv/cromocard/carga:/scripts:ro -v /srv/cromocard/carga/results/<pasta>:/results \
  grafana/k6:2.4.0 run /scripts/scenarios/carga-pico.js
```

Quem acompanha encerra o k6 se o `await` do `iostat -x` passar de 100 ms por 30 s ou o `/health` de hml deixar de
responder 200. Testes 6, 7 e 8 não rodam em hml.

## Fase 2b — projeto descartável no servidor

Igual à fase 1, no servidor, com o projeto `cromocard-carga` e o k6 limitado a `--cpus 1 --memory 512m`. Use portas
que não colidam com nada (`CARGA_API_PORT`, `CARGA_DB_PORT`) e apague tudo no fim com `down -v`.
