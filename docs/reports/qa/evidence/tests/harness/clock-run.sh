#!/usr/bin/env bash
# Unit suites (API, web, backup agent) with "now" shifted by N days.
#   clock-run.sh <days...>
# A temporary sanity spec proves that the shift reaches the Vitest workers.
set -uo pipefail
A="$(cd "$(dirname "$0")/.." && pwd)"
export TMPDIR="$A/tmp"
S="$A/src/apps"
for d in api/src web/src backup-agent/src; do
  ext=spec.ts
  [[ "$d" == web/src ]] && ext=test.ts
  printf "import { it } from 'vitest';\nit('qa clock sanity', () => { process.stdout.write('QA-NOW ' + new Date().toISOString() + '\\\\n'); });\n" > "$S/$d/zz-qa-clock.$ext"
done
trap 'rm -f "$S/api/src/zz-qa-clock.spec.ts" "$S/web/src/zz-qa-clock.test.ts" "$S/backup-agent/src/zz-qa-clock.spec.ts"' EXIT
for days in "$@"; do
  for app in api web backup-agent; do
    json="$A/logs/clock-$app-$days.json"
    log="$A/logs/clock-$app-$days.log"
    (cd "$S/$app" && QA_CLOCK_OFFSET_MS=$((days * 86400000)) NODE_OPTIONS="--require $A/harness/clock-shift.cjs" \
      pnpm exec vitest run --maxWorkers=2 --minWorkers=1 --reporter=default --reporter=json --outputFile.json="$json" > "$log" 2>&1)
    code=$?
    printf '%s\t+%sd\texit=%s\t%s\t%s\n' "$app" "$days" "$code" "$(grep -a -o 'QA-NOW [0-9TZ:.-]*' "$log" | head -1)" "$(node -e '
      const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
      const bad = r.testResults.flatMap((f) => f.assertionResults.filter((t) => t.status === "failed").map((t) => f.name.split("/").pop() + " :: " + t.fullName.trim()));
      process.stdout.write("failed=" + r.numFailedTests + "/" + r.numTotalTests + (bad.length ? "\t" + bad.join(" | ") : ""));
    ' "$json")"
  done
done
