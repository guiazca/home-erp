#!/usr/bin/env bash
# A request in flight when the lock is set is acknowledged (201) but absent from the safety backup, which also becomes unrestorable (QA image with pause points).
# usage: BKP-008.sh <base url, e.g. http://127.0.0.1:18080>   exit 1 = defect present, 0 = absent
HOOKS=1
. "$(dirname "$0")/_stack.sh" "${1:-}"
exec node s11-writes-during-restore.mjs inflight
