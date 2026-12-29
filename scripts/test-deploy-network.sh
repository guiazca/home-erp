#!/usr/bin/env bash
# Prova a topologia de rede de deploy/compose.prod.yaml (RV-03):
#  1. o compose valida e cada serviço está só nas redes previstas;
#  2. com redes iguais às do compose, a API só sai para a Internet pela rede egress,
#     a base de dados nunca sai, o nginx (web) fala com a API e não alcança a base de dados.
# Os contentores são stubs (nginx) com nomes únicos, removidos no fim. Não usa
# o projeto Compose real nem volumes.
#   scripts/test-deploy-network.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
IMAGE="${NGINX_IMAGE:-nginxinc/nginx-unprivileged:1.28-bookworm}"
ID="$$"
EDGE="home-erp-net-test-edge-$ID"
EGRESS="home-erp-net-test-egress-$ID"
FRONT="home-erp-net-test-front-$ID"
BACK="home-erp-net-test-back-$ID"
WEB="home-erp-net-test-web-$ID"
API="home-erp-net-test-api-$ID"
DB="home-erp-net-test-db-$ID"
WORK="$(mktemp -d)"
fail=0

cleanup() {
  docker rm -f "$WEB" "$API" "$DB" >/dev/null 2>&1 || true
  docker network rm "$EDGE" "$EGRESS" "$FRONT" "$BACK" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

check() { # <nome> <comando…>
  local label="$1"; shift
  if "$@"; then echo "ok   $label"; else echo "FAIL $label"; fail=1; fi
}

# 1. O compose real: redes por serviço e «internal».
COMPOSE_JSON="$WORK/compose.json"
ENV_FILE=/dev/null BACKUP_AGENT_ENV_FILE=/dev/null POSTGRES_ENV_FILE=/dev/null HOME_ERP_VERSION=0.0.0 \
  docker compose -p "rev-net-config-$ID" -f "$ROOT/deploy/compose.prod.yaml" config --format json > "$COMPOSE_JSON"

nets_of() { node -e 'const c=require(process.argv[1]); console.log(Object.keys(c.services[process.argv[2]].networks||{}).sort().join(","))' "$COMPOSE_JSON" "$1"; }

check "api nas redes frontend, backend e egress" test "$(nets_of api)" = "backend,egress,frontend"
check "postgres e backup-agent só no backend" bash -c "[ \"\$(node -e 'const c=require(process.argv[1]);console.log([\"postgres\",\"backup-agent\"].map(s=>Object.keys(c.services[s].networks).join(\"\")).join(\" \"))' '$COMPOSE_JSON')\" = 'backend backend' ]"
check "web nas redes edge e frontend" test "$(nets_of web)" = "edge,frontend"
check "frontend e backend são internal (sem rota para a Internet)" bash -c "node -e 'const c=require(process.argv[1]);process.exit(c.networks.frontend.internal && c.networks.backend.internal?0:1)' '$COMPOSE_JSON'"
check "só edge e egress têm saída" bash -c "node -e 'const c=require(process.argv[1]);process.exit(Object.keys(c.networks).filter(n=>!c.networks[n].internal).sort().join()===\"edge,egress\"?0:1)' '$COMPOSE_JSON'"
check "só a api está na rede egress" bash -c "node -e 'const c=require(process.argv[1]);process.exit(Object.keys(c.services).filter(s=>\"egress\" in c.services[s].networks).join()===\"api\"?0:1)' '$COMPOSE_JSON'"
OFFLINE_JSON="$WORK/offline.json"
HOME_ERP_API_OFFLINE=true ENV_FILE=/dev/null BACKUP_AGENT_ENV_FILE=/dev/null POSTGRES_ENV_FILE=/dev/null HOME_ERP_VERSION=0.0.0 \
  docker compose -p "rev-net-config-$ID" -f "$ROOT/deploy/compose.prod.yaml" config --format json > "$OFFLINE_JSON"
check "HOME_ERP_API_OFFLINE=true corta a saída da api" bash -c "node -e 'const c=require(process.argv[1]);process.exit(c.networks.egress.internal===true?0:1)' '$OFFLINE_JSON'"

# 2. Execução com as mesmas redes (internal) e stubs.
docker network create --internal "$FRONT" >/dev/null
docker network create --internal "$BACK" >/dev/null
docker network create "$EDGE" >/dev/null
docker network create "$EGRESS" >/dev/null

mkdir -p "$WORK/api" "$WORK/db" "$WORK/html"
printf 'server { listen 3333; location / { default_type text/plain; return 200 "api-stub\\n"; } }\n' > "$WORK/api/default.conf"
printf 'server { listen 8080; location / { default_type text/plain; return 200 "db-stub\\n"; } }\n' > "$WORK/db/default.conf"
printf '<!doctype html><p>ok</p>\n' > "$WORK/html/index.html"

# API: fala com o nginx (frontend) e com a base (backend).
docker run -d --name "$API" --network "$FRONT" --network-alias api \
  -v "$WORK/api/default.conf:/etc/nginx/conf.d/default.conf:ro" "$IMAGE" >/dev/null
docker network connect "$BACK" "$API"
# Base de dados (stub): só no backend.
docker run -d --name "$DB" --network "$BACK" --network-alias postgres \
  -v "$WORK/db/default.conf:/etc/nginx/conf.d/default.conf:ro" "$IMAGE" >/dev/null
# Web: o nginx real do deploy, nas redes edge e frontend.
docker run -d --name "$WEB" --network "$FRONT" --read-only --tmpfs /tmp --tmpfs /var/cache/nginx \
  -v "$ROOT/deploy/nginx.conf:/etc/nginx/conf.d/default.conf:ro" \
  -v "$ROOT/deploy/security-headers.conf:/etc/nginx/security-headers.conf:ro" \
  -v "$WORK/html:/usr/share/nginx/html:ro" "$IMAGE" >/dev/null
docker network connect "$EDGE" "$WEB"

for _ in $(seq 1 30); do
  docker exec "$WEB" curl -fsS http://127.0.0.1:8080/healthz >/dev/null 2>&1 && break
  sleep 1
done

# Dentro de um contentor, um alvo alcançável responde; um inalcançável falha (curl com tempo limite).
reach() { docker exec "$1" curl -sS -m 5 -o /dev/null "$2" >/dev/null 2>&1; }

check "a API responde a partir do web (proxy /api/)" bash -c "docker exec '$WEB' curl -fsS -m 5 http://127.0.0.1:8080/api/v1/x | grep -q api-stub"
check "sem a rede egress, a API não alcança a Internet (1.1.1.1)" bash -c "! docker exec '$API' curl -sS -m 5 -o /dev/null http://1.1.1.1/ >/dev/null 2>&1"
docker network connect "$EGRESS" "$API"
check "com a rede egress, a API alcança a Internet (1.1.1.1)" reach "$API" http://1.1.1.1/
check "a base de dados continua sem Internet" bash -c "! docker exec '$DB' curl -sS -m 5 -o /dev/null http://1.1.1.1/ >/dev/null 2>&1"
check "a API alcança a base de dados (backend)" reach "$API" http://postgres:8080/
check "o web não alcança a base de dados (postgres não resolve a partir do edge/frontend)" bash -c "! docker exec '$WEB' curl -sS -m 5 -o /dev/null http://postgres:8080/ >/dev/null 2>&1"
# O web tem saída: está na rede edge, a única que o anfitrião pode publicar (uma rede internal não aceita portos publicados).

if [[ "$fail" == 0 ]]; then echo "RESULTADO: todas as verificações passaram"; else echo "RESULTADO: falhou"; fi
exit "$fail"
