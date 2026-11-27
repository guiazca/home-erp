#!/usr/bin/env bash
# Runs every reproduction from a FRESH database each, on its own API instance (port 3346).
# Meant to be started in the background.
SP=$SP; A=$SP/agents/domain
: > $A/evidence/repros.txt
for f in $A/repro/DOM-*.mjs; do
  id=$(basename $f .mjs); db=dom_repro_$(echo ${id#DOM-})
  docker exec home-erp-qa-domain-pg psql -U qa -d qa -q -c "drop database if exists $db" -c "create database $db" >/dev/null
  (cd <repo>/apps/api && DATABASE_URL="postgresql://qa@127.0.0.1:5447/$db?schema=public&connection_limit=10" pnpm exec prisma migrate deploy >/dev/null 2>&1)
  $A/harness/api.sh start $db 3346 Pacific/Auckland >/dev/null || { echo "$id: api did not start" >> $A/evidence/repros.txt; continue; }
  out=$(CLOCK_FILE=$A/clock-3346.txt node $f http://127.0.0.1:3346 2>&1); code=$?
  { echo "=== $id exit $code"; echo "$out"; } >> $A/evidence/repros.txt
  $A/harness/api.sh stop 3346 >/dev/null
  docker exec home-erp-qa-domain-pg psql -U qa -d qa -q -c "drop database $db" >/dev/null
done
grep '^===' $A/evidence/repros.txt
