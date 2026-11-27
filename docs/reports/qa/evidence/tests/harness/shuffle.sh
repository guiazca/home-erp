#!/usr/bin/env bash
# Order dependence: run suites with files AND tests shuffled, recorded seeds.
#   shuffle.sh <label> <integration: yes|no> <seed...>
set -uo pipefail
A="$(cd "$(dirname "$0")/.." && pwd)"
export TMPDIR="$A/tmp"
label="$1"; it="$2"; shift 2
out="$A/evidence/shuffle-$label.tsv"
printf 'suite\tseed\texit\tpassed\tfailed\ttotal\tfailed_tests\n' > "$out"
summary() {
  node -e '
    const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    const bad = r.testResults.flatMap((f) => f.assertionResults.filter((t) => t.status === "failed").map((t) => f.name.split("/").pop() + " :: " + t.fullName.trim()));
    process.stdout.write([r.numPassedTests, r.numFailedTests, r.numTotalTests, bad.join(" | ") || "-"].join("\t"));
  ' "$1" 2>/dev/null || printf 'NA\tNA\tNA\tno-json'
}
one() { # suite dir seed vitest-args...
  local name="$1" dir="$2" seed="$3"; shift 3
  local json="$A/logs/shuf-$label-$name-$seed.json"
  (cd "$dir" && pnpm exec vitest run "$@" --maxWorkers=2 --minWorkers=1 --sequence.shuffle --sequence.seed="$seed" \
     --reporter=default --reporter=json --outputFile.json="$json" > "$A/logs/shuf-$label-$name-$seed.log" 2>&1)
  local code=$?
  printf '%s\t%s\t%s\t%s\n' "$name" "$seed" "$code" "$(summary "$json")" | tee -a "$out"
}
for seed in "$@"; do
  if [[ "$it" == yes ]]; then
    db="shuf${label}${seed}_it"
    url="postgresql://qa@127.0.0.1:5447/$db?schema=public"
    docker exec home-erp-qa-tests-pg psql -U qa -d qa -qc "create database $db template tmpl_it" || exit 2
    DATABASE_URL="$url" TEST_DATABASE_URL="$url" one integration "$A/src/apps/api" "$seed" -c vitest.integration.config.ts
  else
    one api "$A/src/apps/api" "$seed"
    one web "$A/src/apps/web" "$seed"
    one agent "$A/src/apps/backup-agent" "$seed"
  fi
done
echo done
