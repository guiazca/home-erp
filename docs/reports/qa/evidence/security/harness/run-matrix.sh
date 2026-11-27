#!/usr/bin/env bash
# Fresh database + API + fake agent, then the full matrix. usage: run-matrix.sh [db]
set -e
A=$(cd "$(dirname "$0")/.." && pwd); db=${1:-sec_matrix}
docker exec home-erp-qa-security-pg psql -U qa -d qa -qc "drop database if exists $db with (force)" -c "create database $db"
(cd <repo>/apps/api && DATABASE_URL="postgresql://qa@127.0.0.1:5441/$db?schema=public" pnpm exec prisma migrate deploy >/dev/null 2>&1)
rm -rf "$A/files"; mkdir -p "$A/files"; : > "$A/agent-calls.log"
"$A/harness/start-api.sh" api 3341 $db BACKUP_AGENT_URL=http://127.0.0.1:3349 BACKUP_AGENT_TOKEN=qa-synthetic-agent-token-0123456789abcdef
cd "$A/harness" && QA_DB=$db QA_AGENT_LOG="$A/agent-calls.log" node matrix.mjs http://127.0.0.1:3341
