#!/usr/bin/env bash
# exit 1 (defect present) when ANY of the given mutations survives unit + integration.
set -uo pipefail
A="$(cd "$(dirname "$0")/.." && pwd)"
export TMPDIR="$A/tmp"
out="$(cd "$A" && node harness/mutate.mjs "$@")" || { echo "$out"; exit 2; }
echo "$out"
if grep -q 'SOBREVIVEU' <<<"$out"; then echo "DEFECT PRESENT: a mutation survived"; exit 1; fi
if grep -q 'INSPECIONAR' <<<"$out"; then exit 2; fi
echo "defect absent: every mutation was caught"; exit 0
