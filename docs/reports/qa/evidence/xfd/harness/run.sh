#!/usr/bin/env bash
# usage: run.sh <repro.mjs> <db>   fresh database, migrate, (re)start API, run repro, save evidence
SP=$SP; X=$SP/agents/xfd
$X/lib/api.sh stop >/dev/null; echo "" > $X/clock.txt
docker exec home-erp-qa-xfd-pg psql -U qa -d qa -q -c "drop database if exists $2 with (force)" -c "create database $2"
(cd <repo>/apps/api && DATABASE_URL="postgresql://qa@127.0.0.1:5451/$2?schema=public" pnpm exec prisma migrate deploy >/dev/null 2>&1) || { echo migrate-failed; exit 2; }
$X/lib/api.sh start $2 >/dev/null
node $X/repro/$1 http://127.0.0.1:3361/api/v1 > $X/evidence/${1%.mjs}.txt 2>&1; code=$?
cat $X/evidence/${1%.mjs}.txt; echo "exit=$code" | tee -a $X/evidence/${1%.mjs}.txt
