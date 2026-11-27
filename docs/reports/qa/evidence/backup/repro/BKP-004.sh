#!/usr/bin/env bash
# After downtime the scheduler runs once per MISSED slot and retention wipes the history (~3 min).
# usage: BKP-004.sh <base url, e.g. http://127.0.0.1:18080>   exit 1 = defect present, 0 = absent
. "$(dirname "$0")/_stack.sh" "${1:-}"
exec node s5-missed-schedule.mjs 4 2 200
