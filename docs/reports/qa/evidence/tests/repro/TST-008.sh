#!/usr/bin/env bash
# The native-dialog guard misses bare confirm(). exit 1 = present.
# Prerequisites: ./_setup.sh
A="$(cd "$(dirname "$0")/.." && pwd)"; export TMPDIR="$A/tmp"
cd "$A/src/apps/web"; f=src/pages/RulesPage.tsx; cp "$f" "$A/tmp/RulesPage.orig"; trap 'cp "$A/tmp/RulesPage.orig" "$A/src/apps/web/$f"' EXIT
printf "\nexport const qaProbe = () => confirm('x');\n" >> "$f"
if pnpm exec vitest run confirmations -t "no screen opens a native browser dialog" --maxWorkers=2 --minWorkers=1; then echo "DEFECT PRESENT"; exit 1; fi
exit 0
