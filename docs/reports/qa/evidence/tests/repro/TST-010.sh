#!/usr/bin/env bash
# ci-scope.sh answers code=false when git diff fails (no merge base). exit 1 = present.
# Prerequisites: ./_setup.sh
A="$(cd "$(dirname "$0")/.." && pwd)"; export TMPDIR="$A/tmp"
out="$(node "$A/harness/ci-scope-cases.mjs" "$A/src/scripts/ci-scope.sh" "$A/tmp")"; line="$(grep "no merge base" <<<"$out")"; echo "$line"
grep -q "code=false database=false" <<<"$line" && { echo "DEFECT PRESENT"; exit 1; }
exit 0
