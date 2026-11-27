#!/usr/bin/env bash
# Repeats the integration suite and records one line per run. No retries: every
# run is counted as it comes out.
#   it-repeat.sh <mode: reused|fresh> <runs> <label> [extra URL params]
set -uo pipefail
A="$(cd "$(dirname "$0")/.." && pwd)"
export TMPDIR="$A/tmp"
mode="$1"; runs="$2"; label="$3"; extra="${4:-}"
cd "$A/src/apps/api" || exit 2
out="$A/evidence/it-repeat-$label.tsv"
printf 'run\tmode\tdb\texit\tpassed\tfailed\ttotal\tfailed_files\tstart_utc\tend_utc\tsecs\tdb_size\tload1\n' > "$out"
for i in $(seq 1 "$runs"); do
  if [[ "$mode" == fresh ]]; then db="r${label}${i}_it"; else db="reuse_${label}_it"; fi
  url="postgresql://qa@127.0.0.1:5447/$db?schema=public$extra"
  if [[ "$mode" == fresh || "$i" == 1 ]]; then
    docker exec home-erp-qa-tests-pg psql -U qa -d qa -qc "create database $db" || exit 2
    DATABASE_URL="$url" pnpm exec prisma migrate deploy > "$A/logs/mig-$label-$i.log" 2>&1 || exit 2
  fi
  json="$A/logs/it-$label-$i.json"
  start="$(date -u +%Y-%m-%dT%H:%M:%SZ)"; s0=$(date +%s)
  DATABASE_URL="$url" TEST_DATABASE_URL="$url" pnpm exec vitest run -c vitest.integration.config.ts \
    --maxWorkers=2 --minWorkers=1 --reporter=default --reporter=json --outputFile.json="$json" \
    > "$A/logs/it-$label-$i.log" 2>&1
  code=$?
  end="$(date -u +%Y-%m-%dT%H:%M:%SZ)"; s1=$(date +%s)
  stats="$(node -e '
    const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    const bad = r.testResults.filter((f) => f.status !== "passed").map((f) => f.name.split("/").pop());
    process.stdout.write([r.numPassedTests, r.numFailedTests, r.numTotalTests, bad.join(",") || "-"].join("\t"));
  ' "$json" 2>/dev/null || printf 'NA\tNA\tNA\tno-json')"
  size="$(docker exec home-erp-qa-tests-pg psql -U qa -d "$db" -tAc 'select pg_database_size(current_database())')"
  load="$(sysctl -n vm.loadavg | awk '{print $2}')"
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$i" "$mode" "$db" "$code" "$stats" "$start" "$end" "$((s1 - s0))" "$size" "$load" | tee -a "$out"
  # A fresh database that passed is dropped to save memory/disk; a failed one is kept.
  if [[ "$mode" == fresh && "$code" == 0 ]]; then
    docker exec home-erp-qa-tests-pg psql -U qa -d qa -qc "drop database $db" || true
  fi
done
echo done
