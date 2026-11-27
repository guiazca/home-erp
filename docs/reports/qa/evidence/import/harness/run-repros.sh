#!/usr/bin/env bash
# Runs every reproduction once, each against a fresh empty database. usage: run-repros.sh [IMP-001 ...]
cd "$(dirname "$0")/.."
A="$PWD"
API=<repo>/apps/api
ids=("$@")
if [ ${#ids[@]} -eq 0 ]; then ids=($(ls repro/IMP-*.mjs | sed 's#repro/##; s#.mjs##')); fi
mkdir -p evidence/repro
[ -f api.pid ] && kill "$(cat api.pid)" 2>/dev/null
sleep 1
for id in "${ids[@]}"; do
  db="r_$(echo "$id" | tr 'A-Z-' 'a-z_')"
  docker exec home-erp-qa-import-pg psql -U qa -d qa -qc "drop database if exists $db" -c "create database $db" >/dev/null 2>&1
  (cd "$API" && DATABASE_URL="postgresql://qa@127.0.0.1:5443/$db?schema=public" pnpm exec prisma migrate deploy >/dev/null 2>&1)
  harness/start-api.sh "$db" >/dev/null || { echo "$id: API did not start"; continue; }
  extra=()
  case "$id" in
    IMP-014) extra=("$(cat api.pid)"); export RESTART_CMD="$A/harness/start-api.sh $db" ;;
    IMP-017) extra=(home-erp-qa-import-pg "$db") ;;
  esac
  node "repro/$id.mjs" http://127.0.0.1:3343 ${extra[@]+"${extra[@]}"} > "evidence/repro/$id.txt" 2>&1
  code=$?
  echo "$id exit=$code $(tail -n 1 "evidence/repro/$id.txt")"
  kill "$(cat api.pid)" 2>/dev/null
  sleep 1
done
echo REPROS_DONE
