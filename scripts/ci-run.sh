#!/usr/bin/env bash
# Runs one pnpm task for the packages of one CI job.
#   scripts/ci-run.sh <task> <fe|be>
#   fe  the front end: apps/web
#   be  the back end: apps/api, then every other package (apps/backup-agent, apps/mcp-server, ...)
# Each job asks for its own group, so a front-end change does not run the back end.
set -euo pipefail
task="${1:?usage: ci-run.sh <task> <fe|be>}"
group="${2:?usage: ci-run.sh <task> <fe|be>}"

case "$group" in
  fe)
    pnpm --filter @home-erp/web "$task"
    ;;
  be)
    pnpm --filter @home-erp/api "$task"
    pnpm -r --filter '!@home-erp/api' --filter '!@home-erp/web' "$task"
    ;;
  *)
    echo "ci-run: unknown group '$group' (use fe or be)" >&2
    exit 2
    ;;
esac
