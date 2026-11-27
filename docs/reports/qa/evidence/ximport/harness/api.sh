#!/usr/bin/env bash
# start|stop my own API (port 3349) and wait until it answers.
set -u
A=$SP/agents/ximport
case "$1" in
  stop) kill -${2:-TERM} $(cat $A/api.pid) 2>/dev/null; true ;;
  start)
    cd <repo>/apps/api
    DATABASE_URL="postgresql://qa@127.0.0.1:5449/${XDB:-ximp}?schema=public&connection_limit=10" API_PORT=3349 NODE_ENV=development CORS_ORIGINS=http://127.0.0.1:5189 SESSION_SECRET=qa-synthetic-session-secret-0123456789abcdef STORAGE_DIR=$A/files nohup node dist/main.js >> $A/api.log 2>&1 &
    echo $! > $A/api.pid
    curl -s --retry 40 --retry-delay 1 --retry-connrefused http://127.0.0.1:3349/health/ready; echo ;;
esac
