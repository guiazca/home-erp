#!/usr/bin/env bash
# usage: api.sh start <db> <port> <process TZ> [name] | stop <port>
SP=$SP; A=$SP/agents/domain
if [ "$1" = start ]; then
  db=$2; port=$3; tz=$4
  : > $A/clock-$port.txt
  cd <repo>/apps/api
  TZ="$tz" CLOCK_FILE=$A/clock-$port.txt DATABASE_URL="postgresql://qa@127.0.0.1:5447/$db?schema=public&connection_limit=10" API_PORT=$port NODE_ENV=development \
    SESSION_SECRET=qa-synthetic-session-secret-0123456789abcdef STORAGE_DIR=$A/files CORS_ORIGINS=http://127.0.0.1:5187 \
    nohup node --require $A/harness/fake-clock.cjs dist/main.js > $A/api-$port.log 2>&1 &
  echo $! > $A/api-$port.pid
  for _ in $(seq 1 60); do curl -sf http://127.0.0.1:$port/health/ready >/dev/null && { echo "api $port up pid $(cat $A/api-$port.pid)"; exit 0; }; sleep 0.5; done
  echo FAIL; tail -30 $A/api-$port.log; exit 1
else
  port=$2; [ -f $A/api-$port.pid ] && kill "$(cat $A/api-$port.pid)" && rm $A/api-$port.pid && echo stopped $port
fi
