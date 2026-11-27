#!/usr/bin/env bash
# secret-scan.sh misses synthetic secrets in common forms. exit 1 = present.
# Prerequisites: ./_setup.sh
A="$(cd "$(dirname "$0")/.." && pwd)"; export TMPDIR="$A/tmp"
out="$(node "$A/harness/secret-scan-cases.mjs" "$A/src/scripts/secret-scan.sh" "$A/tmp")"; echo "$out"
grep -q "NOT DETECTED" <<<"$out" && { echo "DEFECT PRESENT"; exit 1; }
exit 0
