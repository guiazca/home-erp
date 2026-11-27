#!/usr/bin/env bash
# usage: run.sh <repro.mjs> <runs>   fresh database and API per run; audited build in apps/api/dist
SP=$SP
V=$SP/agents/coord/verify-con; R=$1; N=$2
cd <repo>/apps/api
for k in $(seq 1 $N); do
  db="v2_$(basename $R .mjs | tr 'A-Z-' 'a-z_')_$k"
  docker exec home-erp-qa-coord-pg psql -U qa -d qa -qc "create database $db" || exit 2
  URL="postgresql://qa@127.0.0.1:5450/$db?schema=public&connection_limit=10"
  DATABASE_URL="$URL" pnpm exec prisma migrate deploy >/dev/null 2>&1 || exit 2
  lsof -nP -iTCP:3360 -sTCP:LISTEN -t >/dev/null && { echo "port 3360 busy"; exit 2; }
  DATABASE_URL="$URL" API_PORT=3360 NODE_ENV=development SESSION_SECRET=qa-synthetic-session-secret-0123456789abcdef STORAGE_DIR=$V/files nohup node dist/main.js > $V/api-$db.log 2>&1 &
  pid=$!
  curl -fsS --retry 40 --retry-delay 1 --retry-all-errors -m 3 http://127.0.0.1:3360/health/ready >/dev/null 2>&1 || { echo "API not ready"; kill $pid; exit 2; }
  echo "run $k | $(basename $R) | load:$(uptime | sed -E 's/.*load averages?://')"
  node $R http://127.0.0.1:3360; echo "exit=$?"
  kill $pid; wait $pid 2>/dev/null
done
