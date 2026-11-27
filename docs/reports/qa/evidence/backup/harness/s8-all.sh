#!/usr/bin/env bash
# Runs s8-interrupt.mjs for a list of "phase:how" pairs, each on a FRESH isolated stack, sequentially.
A=$SP/agents/backup
. $A/harness/stack.sh home-erp-testqa 18080; export HOME_ERP_IMAGE=home-erp-local-qahook; . $A/harness/fresh.sh
for pair in "$@"; do
  phase="${pair%%:*}"; how="${pair##*:}"
  if ! fresh; then echo "RESULT $phase $how: stack did not start"; continue; fi
  (cd $A/harness && node s8-interrupt.mjs "$phase" "$how" > $A/logs/s8-$phase-$how.log 2>&1)
  rc=$?
  grep -E '^RESULT' $A/logs/s8-$phase-$how.log || echo "RESULT $phase $how: harness error rc=$rc: $(grep -m1 -E 'Error' $A/logs/s8-$phase-$how.log)"
done
echo ALLDONE
