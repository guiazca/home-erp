#!/usr/bin/env bash
# Follows docs/operations/24-contencao-sec-001.md for an operator who already applied
# the first version of the rule (6843ceb) and now copies the corrected nginx.conf (466188a).
# Real docker compose + real sec-001 override; the base file is a minimal stand-in
# (nginx:1.28-alpine, no api service). Project home-erp-qa-xcr, 127.0.0.1:3377.
# Usage: compose-upgrade.sh <xcr-dir>
set -uo pipefail
X="$1"; W="$X/work-compose/deploy"; M="mitigations/sec-001-0.3.0"
rm -rf "$X/work-compose"; mkdir -p "$W/$M"
cp "$X/ref-466188a/deploy/security-headers.conf" "$W/"
cp "$X/ref-466188a/deploy/$M/compose.yaml" "$W/$M/"
cat > "$W/base.yaml" <<'YAML'
services:
  web:
    image: nginx:1.28-alpine
    pull_policy: never
    command: ["timeout", "150", "nginx", "-g", "daemon off;"]
    extra_hosts: ["api:127.0.0.1"]
    ports: ["127.0.0.1:3377:8080"]
    volumes: ["./security-headers.conf:/etc/nginx/security-headers.conf:ro"]
    mem_limit: 64m
    healthcheck:
      test: ["CMD", "curl", "-fsS", "http://127.0.0.1:8080/healthz"]
      interval: 1s
      retries: 20
YAML
dc() { (cd "$W" && timeout 60 docker compose -p home-erp-qa-xcr -f base.yaml -f "$M/compose.yaml" "$@" 2>&1); }
trap 'dc down -v --timeout 2 >/dev/null' EXIT
OLD="$X/ref-6843ceb/deploy/$M/nginx.conf"; NEW="$X/ref-466188a/deploy/$M/nginx.conf"
code() { curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$@" || true; }
state() {
  echo "  contentor: $(docker inspect -f '{{printf "%.12s" .Id}} StartedAt={{.State.StartedAt}}' home-erp-qa-xcr-web-1)"
  echo "  GET /healthz + 'Content-Encoding: 0'  -> $(code -H 'Content-Encoding: 0' http://127.0.0.1:3377/healthz)   (415 = regra nova activa; 200 = regra antiga)"
  echo "  POST /api/  + 'Content-Encoding: 0'   -> $(code -H 'Content-Encoding: 0' -d '{}' http://127.0.0.1:3377/api/v1/x)   (415 = recusado no nginx; 502 = encaminhado para a API, que aqui nao existe)"
  echo "  grep no anfitriao (verificacao do doc): $(grep 'if ($http_content_encoding' "$W/$M/nginx.conf" | sed 's/^ *//')"
  echo "  ficheiro visto dentro do contentor    : $(docker exec home-erp-qa-xcr-web-1 grep 'if ($http_content_encoding' /etc/nginx/conf.d/default.conf | sed 's/^ *//')"
}
start_old() { cp "$OLD" "$W/$M/nginx.conf"; chmod 644 "$W/$M/nginx.conf"; dc up -d --force-recreate --no-deps --wait web >/dev/null; }
echo "compose $(docker compose version --short)"
for how in "cp (mesmo inode)" "mv/rename (inode novo, como rsync, scp com temporario ou git checkout)"; do
  echo; echo "=== Cenario: ficheiro actualizado por $how"
  start_old; echo "[1] versao antiga aplicada"; state
  case "$how" in
    cp*) cp "$NEW" "$W/$M/nginx.conf" ;;
    mv*) cp "$NEW" "$W/$M/nginx.conf.tmp"; chmod 644 "$W/$M/nginx.conf.tmp"; mv "$W/$M/nginx.conf.tmp" "$W/$M/nginx.conf" ;;
  esac
  echo "[2] ficheiro novo copiado; comando documentado: up -d --no-deps web"
  dc up -d --no-deps web | sed 's/^/  compose: /'
  state
  echo "[3] controlo: up -d --force-recreate --no-deps web (nao consta do documento)"
  dc up -d --force-recreate --no-deps --wait web >/dev/null
  state
done
