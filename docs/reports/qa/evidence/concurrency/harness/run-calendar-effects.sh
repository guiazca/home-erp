#!/usr/bin/env bash
set -uo pipefail
cd "$(dirname "$0")/.."
docker start home-erp-qa-concurrency-pg >/dev/null
for _ in $(seq 1 60); do docker exec home-erp-qa-concurrency-pg pg_isready -h 127.0.0.1 -U qa -d qa -q && break; sleep 0.5; done
docker exec home-erp-qa-concurrency-pg psql -U qa -d qa -qc 'drop database if exists repro with (force)' -c 'create database repro template repro_tpl'
harness/serve.sh 3348 repro api-calendar.log; node harness/wait-ready.mjs http://127.0.0.1:3348
QA_DB=repro node harness/calendar-effects.mjs http://127.0.0.1:3348
kill "$(cat api-calendar.log.pid)"
