#!/usr/bin/env bash
# Run in the background: waits (bounded until-loop) for 100 committed lines, then SIGKILLs this auditor's API.
set -uo pipefail
AREA=$SP/agents/imptrace
cd "$AREA"
export TRC_BASE=http://127.0.0.1:3350
BATCH=$(node harness/s11-sigkill.mjs prepare) || exit 2
PID=$(cat api.pid)
node harness/s11-sigkill.mjs send > evidence/s11-send.out 2>&1 &
SENDER=$!
count() { docker exec home-erp-qa-imptrace-pg psql -U qa -d trc -At -c "select count(*) from imported_records where \"batchId\"='$BATCH' and \"isImported\""; }
tries=0
until [ "$(count)" -ge 100 ]; do
  tries=$((tries+1)); if [ $tries -ge 300 ] || ! kill -0 $SENDER 2>/dev/null; then echo "threshold not reached"; wait $SENDER; cat evidence/s11-send.out | cut -c1-300; exit 3; fi
  sleep 0.2
done
if ps -p "$PID" -o command= | grep -q "dist/main.js" && lsof -nP -a -p "$PID" -iTCP:3350 -sTCP:LISTEN >/dev/null; then
  kill -9 "$PID"; echo "SIGKILL sent to my API pid $PID at count >= 100"; rm -f api.pid
else echo "pid $PID is not my API; nothing killed"; exit 4; fi
wait $SENDER; cat evidence/s11-send.out
harness/api.sh start && curl -s --retry 60 --retry-delay 1 --retry-connrefused -o /dev/null http://127.0.0.1:3350/health/ready
node harness/s11-sigkill.mjs inspect
