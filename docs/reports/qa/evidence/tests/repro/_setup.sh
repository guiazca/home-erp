#!/usr/bin/env bash
# Rebuilds what the TST reproductions need (all inside this audit folder, plus
# the audit's own PostgreSQL). These findings are about tests and CI, so there is
# no API base URL argument.
set -euo pipefail
A="$(cd "$(dirname "$0")/.." && pwd)"
REPO="${REPO:-<repo>}"
SP="$(cd "$A/../.." && pwd)"
export TMPDIR="$A/tmp"; mkdir -p "$A/src" "$A/tmp" "$A/logs/mut" "$A/evidence" "$A/files"
[[ -f "$A/src/package.json" ]] || git -C "$REPO" archive 71db752 | tar -x -C "$A/src"
(cd "$A/src" && CI=true pnpm install --frozen-lockfile --offline && cd apps/api && pnpm db:generate)
docker inspect home-erp-qa-tests-pg >/dev/null 2>&1 || "$SP/bin/qa-pg.sh" up tests 5447
if ! docker exec home-erp-qa-tests-pg psql -U qa -d qa -tAc "select 1 from pg_database where datname='tmpl_it'" | grep -q 1; then
  docker exec home-erp-qa-tests-pg psql -U qa -d qa -qc 'create database tmpl_it'
  (cd "$A/src/apps/api" && DATABASE_URL='postgresql://qa@127.0.0.1:5447/tmpl_it?schema=public' pnpm exec prisma migrate deploy)
fi
