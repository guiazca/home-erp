#!/usr/bin/env bash
# One integration run on a fresh database, with the process clock moved to a given day.
# usage: run-date.sh <api dir> <YYYY-MM-DD|real> <label> [vitest args...]
set -uo pipefail
api="$1"; date="$2"; label="$3"; shift 3
T="$(cd "$(dirname "$0")" && pwd)"; PG=home-erp-qa-tstfix-pg
db="run_$(echo "$label-$date" | tr -c 'a-zA-Z0-9\n' '_' | tr 'A-Z' 'a-z')_it"
docker exec $PG psql -U qa -d qa -qtAc "create database $db template tmpl_it" || exit 9
dbclock=real
# Optional: move the database clock defaults by the same offset, so both clocks agree.
if [[ "${SHIFT_DB:-0}" == 1 && "$date" != real ]]; then
  secs=$(node -e 'process.stdout.write(String(Math.round((Date.parse(process.argv[1]+"T12:00:00Z")-Date.now())/1000)))' "$date")
  docker exec -i $PG psql -U qa -d $db -qtA -v ON_ERROR_STOP=1 -v secs="$secs" < "$T/shift-db.sql" >/dev/null || exit 9
  # Proof: a row inserted with the default must carry the shifted day.
  dbclock="$(docker exec -i $PG psql -U qa -d $db -qtA -v ON_ERROR_STOP=1 <<'SQL'
create temp table clock_probe (like households including defaults);
insert into clock_probe (id, name, "updatedAt") values (gen_random_uuid(), 'probe', now());
select to_char("createdAt" at time zone 'UTC', 'YYYY-MM-DD') from clock_probe;
SQL
)"
  [[ "$dbclock" == "$date" ]] || { echo "db clock proof failed: $dbclock" >&2; exit 9; }
fi
url="postgresql://qa@127.0.0.1:5471/$db?schema=public"
log="$T/$label-$date.log"; proof="$T/$label-$date.proof"; rm -f "$proof"
if [[ "$date" == real ]]; then
  (cd "$api" && DATABASE_URL="$url" TEST_DATABASE_URL="$url" pnpm exec vitest run -c vitest.integration.config.ts "$@" > "$log" 2>&1)
else
  (cd "$api" && DATABASE_URL="$url" TEST_DATABASE_URL="$url" QA_TODAY="$date" QA_PROOF="$proof" NODE_OPTIONS="--require $T/shift-clock.cjs" pnpm exec vitest run -c vitest.integration.config.ts "$@" > "$log" 2>&1)
fi
code=$?
docker exec $PG psql -U qa -d qa -qtAc "drop database $db with (force)"
seen="$( [[ -f $proof ]] && awk '{print $NF}' "$proof" | sort -u | tr '\n' ' ' )"
summary="$(sed -E 's/\x1b\[[0-9;]*m//g' "$log" | grep -E '^ +(Test Files|Tests) ' | tr -s ' ' | tr '\n' '|')"
why="$(sed -E 's/\x1b\[[0-9;]*m//g' "$log" | grep -m1 -E '^(AssertionError|Error|TypeError)' | cut -c1-90)"
echo "$label  $date  db=$dbclock  exit=$code | $summary clock seen: ${seen:-real} ${why:+| $why}"
