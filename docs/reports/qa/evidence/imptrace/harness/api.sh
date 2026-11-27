#!/usr/bin/env bash
# Start / stop the auditor's own API (port 3350 only). usage: api.sh start|stop
set -euo pipefail
AREA=$SP/agents/imptrace
case "$1" in
  start)
    cd <repo>/apps/api
    DATABASE_URL="postgresql://qa@127.0.0.1:5446/${TRC_DB:-trc}?schema=public&connection_limit=10" \
      API_PORT=3350 NODE_ENV=development \
      SESSION_SECRET=qa-synthetic-session-secret-0123456789abcdef \
      STORAGE_DIR=$AREA/files nohup node dist/main.js >> $AREA/api.log 2>&1 &
    echo $! > $AREA/api.pid
    echo "started pid $(cat $AREA/api.pid)" ;;
  stop)
    if [ ! -f $AREA/api.pid ]; then echo "no api.pid"; exit 0; fi
    pid=$(cat $AREA/api.pid)
    # Only a process that is my API: right command AND listening on my port.
    if ps -p "$pid" -o command= | grep -q "dist/main.js" && lsof -nP -a -p "$pid" -iTCP:3350 -sTCP:LISTEN >/dev/null; then kill "$pid"; rm -f $AREA/api.pid; echo "killed $pid"; else echo "pid $pid not my api"; fi ;;
esac
