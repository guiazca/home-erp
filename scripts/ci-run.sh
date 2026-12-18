#!/usr/bin/env bash
# Runs one pnpm task (typecheck or test) for the packages the scope asks for.
#   scripts/ci-run.sh <task>
# Reads the flags of ci-scope.sh from the environment: SCOPE_ALL, SCOPE_API, SCOPE_WEB,
# SCOPE_OTHER. Everything runs when SCOPE_ALL is true. Each package runs on its own.
set -euo pipefail
task="${1:?usage: ci-run.sh <task>}"

if [[ "${SCOPE_ALL:-true}" == true ]]; then
  pnpm -r "$task"
  exit 0
fi
if [[ "${SCOPE_API:-false}" == true ]]; then
  pnpm --filter @home-erp/api "$task"
fi
if [[ "${SCOPE_WEB:-false}" == true ]]; then
  pnpm --filter @home-erp/web "$task"
fi
if [[ "${SCOPE_OTHER:-false}" == true ]]; then
  pnpm -r --filter '!@home-erp/api' --filter '!@home-erp/web' "$task"
fi
