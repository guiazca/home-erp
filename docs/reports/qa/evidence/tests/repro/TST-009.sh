#!/usr/bin/env bash
# A docs-only push after a code push verifies nothing: the scope of a push to main only covers that push. exit 1 = present.
# Prerequisites: ./_setup.sh
A="$(cd "$(dirname "$0")/.." && pwd)"; export TMPDIR="$A/tmp"
d="$(mktemp -d "$A/tmp/scope-XXXXXX")"; cd "$d"; g() { git -c user.name=t -c user.email=t@example.invalid "$@"; }
g init -q; g commit -q --allow-empty -m base
mkdir -p apps/api/src docs; echo x > apps/api/src/a.ts; g add -A; g commit -q -m "code push (its CI run is cancelled or fails)"; before="$(g rev-parse HEAD)"
echo x > docs/a.md; g add -A; g commit -q -m "docs push"
out="$(bash "$A/src/scripts/ci-scope.sh" "$before")"; echo "$out"
grep -q "^code=false" <<<"$out" && { echo "DEFECT PRESENT"; exit 1; }
exit 0
