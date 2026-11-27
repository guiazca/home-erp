#!/usr/bin/env bash
# One statement import during the archive step: successful backup, restorable by no supported means.
# usage: BKP-002.sh <base url, e.g. http://127.0.0.1:18080>   exit 1 = defect present, 0 = absent
. "$(dirname "$0")/_stack.sh" "${1:-}"
exec node s2-one-import-during-tar.mjs
