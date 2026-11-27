#!/usr/bin/env bash
# A damaged stored original goes unnoticed; retention deletes every restorable backup.
# usage: BKP-003.sh <base url, e.g. http://127.0.0.1:18080>   exit 1 = defect present, 0 = absent
. "$(dirname "$0")/_stack.sh" "${1:-}"
exec node s4-retention-keeps-only-bad.mjs "${MODE:-delete}"
