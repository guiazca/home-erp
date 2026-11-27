#!/usr/bin/env bash
# Remaining sequential stages (one at a time: each uses the shared QA PostgreSQL). Parallelism bounded for host hygiene.
set -uo pipefail
cd "$(dirname "$0")/.."
echo "== recurring2 $(uptime)"
docker exec home-erp-qa-concurrency-pg psql -U qa -d qa -qc 'drop database if exists repro with (force)' -c 'create database repro template repro_tpl'
harness/serve.sh 3348 repro api-rec2.log; node harness/wait-ready.mjs http://127.0.0.1:3348
QA_DB=repro node harness/recurring2.mjs http://127.0.0.1:3348 6 > evidence/recurring-two-processes.jsonl 2>&1; echo "recurring2 exit $?"
kill "$(cat api-rec2.log.pid)"
echo "== dbfail $(uptime)"; QA_DB=dbfail node harness/dbfail.mjs 3 > evidence/dbfail.jsonl 2>&1; echo "dbfail exit $?"
echo "== load $(uptime)"; QA_MAX_PARALLEL=20 QA_DB=load node harness/load.mjs 5150 > evidence/load-seed5150.jsonl 2>&1; echo "load exit $?"
echo "== done $(uptime)"
