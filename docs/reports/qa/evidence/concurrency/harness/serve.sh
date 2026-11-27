#!/usr/bin/env bash
# usage: serve.sh <port> <db> <log>  -> starts the audited API build in the background and records its PID in <log>.pid
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd <repo>/apps/api
DATABASE_URL="postgresql://qa@127.0.0.1:5448/$2?schema=public&connection_limit=10" API_PORT="$1" NODE_ENV=development \
  SESSION_SECRET=qa-synthetic-session-secret-0123456789abcdef STORAGE_DIR="$ROOT/files" \
  nohup node dist/main.js > "$ROOT/$3" 2>&1 &
echo $! > "$ROOT/$3.pid"
