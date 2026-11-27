#!/usr/bin/env bash
# Instance administrator changed between backup and restore ends locked out or without administration (change done by SQL).
# usage: BKP-009.sh <base url, e.g. http://127.0.0.1:18080>   exit 1 = defect present, 0 = absent
. "$(dirname "$0")/_stack.sh" "${1:-}"
exec node s7-admin-edges.mjs
