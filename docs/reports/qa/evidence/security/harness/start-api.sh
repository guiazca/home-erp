#!/usr/bin/env bash
# usage: start-api.sh <name> <apiport> <db> [extra env assignments...]
SP=$SP
A=$SP/agents/security
name=$1; port=$2; db=$3; shift 3
if [ -f $A/$name.pid ]; then kill "$(cat $A/$name.pid)" 2>/dev/null; sleep 1; fi
if lsof -nP -iTCP:$port -sTCP:LISTEN >/dev/null 2>&1; then echo "port $port already in use by another process: refusing"; exit 3; fi
cd <repo>/apps/api
env DATABASE_URL="postgresql://qa@127.0.0.1:5441/$db?schema=public&connection_limit=10" API_PORT=$port API_HOST=127.0.0.1 NODE_ENV=development \
  SESSION_SECRET=qa-synthetic-session-secret-0123456789abcdef STORAGE_DIR=$A/files TRUST_PROXY=loopback CORS_ORIGINS=http://localhost:5173 \
  SYSTEM_INFO_TOKEN= BACKUP_AGENT_URL= BACKUP_AGENT_TOKEN= MAINTENANCE_FILE= "$@" \
  nohup node dist/main.js > $A/$name.log 2>&1 &
echo $! > $A/$name.pid
for i in $(seq 1 40); do kill -0 $(cat $A/$name.pid) 2>/dev/null || break; curl -fsS http://127.0.0.1:$port/health/ready >/dev/null 2>&1 && { echo "$name up on $port pid $(cat $A/$name.pid)"; exit 0; }; sleep 0.5; done
echo "failed"; tail -20 $A/$name.log; exit 1
