#!/usr/bin/env bash
# Runs each repro against a fresh database in the auditor's own PostgreSQL, one API at a time.
set -uo pipefail
AREA=$SP/agents/imptrace
PG=home-erp-qa-imptrace-pg
ids=("$@")
if [ ${#ids[@]} -eq 0 ]; then for f in "$AREA"/repro/TRC-*.mjs; do ids+=("$(basename "$f" .mjs)"); done; fi
for id in "${ids[@]}"; do
  db="trc_$(echo "$id" | tr 'A-Z-' 'a-z_')_$(date +%H%M%S)"
  docker exec "$PG" psql -U qa -d qa -qc "create database $db" || exit 2
  (cd <repo>/apps/api && DATABASE_URL="postgresql://qa@127.0.0.1:5446/$db?schema=public&connection_limit=10" pnpm exec prisma migrate deploy >/dev/null 2>&1) || { echo "migrate failed $id"; exit 2; }
  "$AREA/harness/api.sh" stop >/dev/null
  TRC_DB="$db" "$AREA/harness/api.sh" start >/dev/null
  curl -s --retry 60 --retry-delay 1 --retry-connrefused -o /dev/null http://127.0.0.1:3350/health/ready
  TRC_DB="$db" node "$AREA/repro/$id.mjs" http://127.0.0.1:3350 > "$AREA/evidence/repro-$id.txt" 2>&1
  code=$?
  echo "$id exit=$code db=$db $(head -1 "$AREA/evidence/repro-$id.txt")"
done
