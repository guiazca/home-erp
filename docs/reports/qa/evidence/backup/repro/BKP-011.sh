#!/usr/bin/env bash
# Restore interrupted between the database renames: the documented recover.sh does not converge, and the old administrator password comes back (QA image with pause points).
# usage: BKP-011.sh <base url, e.g. http://127.0.0.1:18080>   exit 1 = defect present, 0 = absent
HOOKS=1
. "$(dirname "$0")/_stack.sh" "${1:-}"
exec node s8-interrupt.mjs p7-no-database kill-agent
