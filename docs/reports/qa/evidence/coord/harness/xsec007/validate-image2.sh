#!/usr/bin/env bash
# usage: validate-image.sh <tag suffix e.g. fix1-arm64> <platform> <dbname>
set -uo pipefail
tag=$1; plat=$2; db=$3
cd <repo>
docker exec home-erp-qa-coord-pg psql -U qa -d qa -qc "create database $db"
docker run -d --platform $plat --name home-erp-qa-coord-api --label home-erp-qa=1 --network home-erp-qa-coord-net --network-alias api --restart unless-stopped -p 127.0.0.1:18260:3333 \
  -e NODE_ENV=production -e API_HOST=0.0.0.0 -e API_PORT=3333 -e TRUST_PROXY=loopback,uniquelocal -e STORAGE_DIR=/tmp/files -e COOKIE_SECURE=false \
  -e SESSION_SECRET=qa-synthetic-session-secret-0123456789abcdef -e DATABASE_URL="postgresql://qa@home-erp-qa-coord-pg:5432/$db?schema=public&connection_limit=5" home-erp-local-qafix:api-$tag >/dev/null
docker run -d --platform $plat --name home-erp-qa-coord-web --label home-erp-qa=1 --network home-erp-qa-coord-net -p 127.0.0.1:18251:8080 home-erp-local-qafix:web-$tag >/dev/null
for _ in $(seq 1 120); do curl -fsS -m1 http://127.0.0.1:18251/api/v1/maintenance >/dev/null 2>&1 && break; sleep 1; done
echo "image arch: $(docker image inspect home-erp-local-qafix:api-$tag --format '{{.Os}}/{{.Architecture}}') | container: $(docker exec home-erp-qa-coord-api node -p 'process.arch+" node "+process.version')"
echo "body-parser in image: $(docker exec home-erp-qa-coord-api sh -c 'ls /app/node_modules/.pnpm | grep -E "^body-parser@" | tr "\n" " "')"
echo "-- API DIRECT"; node $SP/agents/security/repro/SEC-001.mjs http://127.0.0.1:18260 | tail -1; for i in $(seq 1 9); do node $SP/agents/security/repro/SEC-001.mjs http://127.0.0.1:18260 | tail -1; done | sort | uniq -c
node $SP/agents/coord/validation/attack-all.mjs http://127.0.0.1:18260 5
echo "-- THROUGH NGINX (product image)"; for i in $(seq 1 10); do node $SP/agents/security/repro/SEC-001.mjs http://127.0.0.1:18251 | head -1; done | sort | uniq -c
node $SP/agents/coord/validation/attack-all.mjs http://127.0.0.1:18251 5
echo "verify.sh via nginx:"; bash $SP/wt-sec001/deploy/mitigations/sec-001-0.3.0/verify.sh http://127.0.0.1:18251
echo "verify.sh direct to API (no proxy rule there):"; bash $SP/wt-sec001/deploy/mitigations/sec-001-0.3.0/verify.sh http://127.0.0.1:18260
node $SP/agents/coord/validation/legit.mjs http://127.0.0.1:18251
echo "restart count: $(docker inspect -f '{{.RestartCount}}' home-erp-qa-coord-api) | crash lines in log: $(docker logs home-erp-qa-coord-api 2>&1 | grep -cE "Unhandled 'error'|Z_DATA_ERROR")"
r=$(curl -sS -m 5 -X POST -H 'Content-Type: application/json' -H 'Content-Encoding: 0' -d '{}' -w ' HTTP=%{http_code}' http://127.0.0.1:18251/api/v1/sec-001-probe); case "$r" in *"<center>nginx"*) who=nginx;; *) who="the API";; esac; echo "Content-Encoding: 0 via nginx -> ${r##*HTTP=}, answered by $who | rule in web image: $(docker exec home-erp-qa-coord-web grep -c 'http_content_encoding != ""' /etc/nginx/conf.d/default.conf)"
echo "migrations applied: $(docker exec home-erp-qa-coord-pg psql -U qa -d $db -Atc "select count(*) from _prisma_migrations where finished_at is not null") | credential_failures table: $(docker exec home-erp-qa-coord-pg psql -U qa -d $db -Atc "select count(*) from information_schema.tables where table_name='credential_failures'")"
echo "-- LIMIT ACROSS API RESTARTS (through nginx)"; node $SP/agents/coord/validation/restart-limit.mjs http://127.0.0.1:18251 home-erp-qa-coord-api
docker rm -f -v home-erp-qa-coord-api home-erp-qa-coord-web >/dev/null
