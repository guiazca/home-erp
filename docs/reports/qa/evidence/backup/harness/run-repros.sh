#!/usr/bin/env bash
# Runs the given reproductions once each, every one from a fresh database. exit 1 = defect present.
A=$SP/agents/backup
for id in "$@"; do
  start=$(date +%s)
  if [ "$id" = BKP-005 ]; then "$A/repro/BKP-005-stack.sh" http://127.0.0.1:18095 > "$A/evidence/repro-$id.txt" 2>&1; rc=$?
  else "$A/repro/$id.sh" http://127.0.0.1:18080 > "$A/evidence/repro-$id.txt" 2>&1; rc=$?; fi
  echo "REPRO $id exit=$rc $(( $(date +%s)-start ))s | $(grep -E 'DEFECT|defect absent|RESULT|bypass in|cases where|NOT restorable|passed, ' "$A/evidence/repro-$id.txt" | tail -1 | sed $'s/\x1b\\[[0-9;]*m//g' | cut -c1-220)"
done
echo REPROS-DONE
