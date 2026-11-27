#!/usr/bin/env bash
# usage: api.sh start <db> | stop    (own API on 127.0.0.1:3361, clock controlled by $X/clock.txt)
SP=$SP; X=$SP/agents/xfd
stop() { [ -f $X/api.pid ] && { kill "$(cat $X/api.pid)" 2>/dev/null; node -e '
const p=+process.argv[1];const t=Date.now();(function w(){try{process.kill(p,0)}catch{process.exit(0)} if(Date.now()-t>8000)process.exit(1);setTimeout(w,100)})()' "$(cat $X/api.pid)"; rm -f $X/api.pid; }; return 0; }
case "$1" in
  stop) stop; echo stopped ;;
  start)
    stop
    cd <repo>/apps/api
    DATABASE_URL="postgresql://qa@127.0.0.1:5451/$2?schema=public&connection_limit=5" API_PORT=3361 NODE_ENV=development \
      SESSION_SECRET=qa-synthetic-session-secret-0123456789abcdef STORAGE_DIR=$X/files FAKE_NOW_FILE=$X/clock.txt \
      nohup node --require $X/lib/clock-shim.cjs dist/main.js >> $X/api.log 2>&1 &
    echo $! > $X/api.pid
    curl -s --retry 60 --retry-delay 1 --retry-connrefused --max-time 5 --retry-max-time 60 http://127.0.0.1:3361/health/ready; echo ;;
esac
