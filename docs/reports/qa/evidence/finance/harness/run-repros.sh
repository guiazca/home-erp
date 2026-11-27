#!/usr/bin/env bash
# Runs every reproduction from a fresh database, then FIN-005 repeatedly to record its frequency.
# Meant to be launched in the background (it waits for the API to come up).
D="$(cd "$(dirname "$0")/.." && pwd)"
cd "$D"
tag=$(date +%H%M%S)
for f in FIN-001 FIN-002 FIN-003 FIN-004 FIN-005 FIN-006 FIN-007 FIN-008 FIN-009 FIN-012; do
  db="r$(echo "$f" | tr -d 'FIN-')_$tag"
  harness/api.sh start "$db" >/dev/null || exit 2
  node "repro/$f.mjs" http://127.0.0.1:3342 > "evidence/$f.repro.txt" 2>&1
  echo "$f fresh-db exit=$?"
done
harness/api.sh start "freq_$tag" >/dev/null || exit 2
: > evidence/FIN-005.frequency.txt
for i in 1 2 3 4 5 6 7 8; do
  node repro/FIN-005.mjs http://127.0.0.1:3342 > "$D/runs/freq.tmp" 2>&1; code=$?
  echo "run $i exit=$code $(grep '^limit=' "$D/runs/freq.tmp" | tr '\n' ' ')" | tee -a evidence/FIN-005.frequency.txt
  rm -f "$D/runs/freq.tmp"
done
harness/api.sh stop
echo ALL-DONE
