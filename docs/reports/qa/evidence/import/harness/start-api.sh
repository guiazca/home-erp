#!/usr/bin/env bash
# usage: start-api.sh [db] ; starts the audit API on 127.0.0.1:3343, writes api.pid
set -euo pipefail
A="$(cd "$(dirname "$0")/.." && pwd)"
db="${1:-imp}"
cd <repo>/apps/api
DATABASE_URL="postgresql://qa@127.0.0.1:5443/$db?schema=public&connection_limit=10" API_PORT=3343 NODE_ENV=development \
  SESSION_SECRET=qa-synthetic-session-secret-0123456789abcdef STORAGE_DIR="$A/files" \
  nohup node dist/main.js >> "$A/api.log" 2>&1 &
echo $! > "$A/api.pid"
for _ in $(seq 1 60); do curl -sf http://127.0.0.1:3343/health/ready >/dev/null && { echo "api up pid $(cat "$A/api.pid")"; exit 0; }; sleep 0.5; done
echo "api not ready" >&2; exit 1
