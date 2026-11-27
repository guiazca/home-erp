#!/usr/bin/env bash
# usage: api.sh start <db> | stop      (own throwaway API on 127.0.0.1:3342, own DB on 5442)
SP=$SP
D=$SP/agents/finance
stop() { if [ -f $D/api.pid ]; then kill "$(cat $D/api.pid)" 2>/dev/null; for _ in $(seq 1 40); do kill -0 "$(cat $D/api.pid)" 2>/dev/null || break; sleep 0.25; done; rm -f $D/api.pid; fi; }
case "$1" in
  stop) stop ;;
  start)
    stop
    db="$2"
    docker exec home-erp-qa-finance-pg psql -U qa -d qa -Atc "select 1 from pg_database where datname='$db'" | grep -q 1 || { docker exec home-erp-qa-finance-pg psql -U qa -d qa -qc "create database $db"; (cd <repo>/apps/api && DATABASE_URL="postgresql://qa@127.0.0.1:5442/$db?schema=public&connection_limit=10" pnpm exec prisma migrate deploy >/dev/null 2>&1); }
    cd <repo>/apps/api
    DATABASE_URL="postgresql://qa@127.0.0.1:5442/$db?schema=public&connection_limit=10" API_PORT=3342 NODE_ENV=development SESSION_SECRET=qa-synthetic-session-secret-0123456789abcdef STORAGE_DIR=$D/files nohup node dist/main.js > $D/api-$db.log 2>&1 &
    echo $! > $D/api.pid
    for _ in $(seq 1 120); do curl -sf http://127.0.0.1:3342/health/ready >/dev/null && { echo "api up on $db"; exit 0; }; sleep 0.25; done
    echo "api not ready"; exit 1 ;;
esac
