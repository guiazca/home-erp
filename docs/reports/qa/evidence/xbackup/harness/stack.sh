#!/usr/bin/env bash
# usage: stack.sh <n> <0.4.0-alpha.0|0.3.0> up|dc|env ...   (project home-erp-testqaxb<n>, port 18400+n)
set -euo pipefail
X="$(cd "$(dirname "$0")/.." && pwd)"
n="$1"; ver="$2"; cmd="$3"; shift 3
P="home-erp-testqaxb$n"; D="$X/stacks/$P"
src="$X/src-040"; [[ "$ver" == 0.3.0 ]] && src="$X/src-030"
if [[ ! -d "$D" ]]; then
  mkdir -p "$D/backups"; cp -R "$src/deploy" "$D/deploy"
  bash "$D/deploy/scripts/gen-secrets.sh" "$D/.env" "$D/.env.backup-agent" >/dev/null
fi
export COMPOSE_PROJECT_NAME="$P" ENV_FILE="$D/.env" BACKUP_AGENT_ENV_FILE="$D/.env.backup-agent" \
  HOME_ERP_IMAGE=home-erp-local-qa HOME_ERP_VERSION="$ver" WEB_PORT=$((18400+n)) BACKUP_HOST_DIR="$D/backups"
DC=(docker compose -p "$P" -f "$D/deploy/compose.prod.yaml")
case "$cmd" in
  up) "${DC[@]}" up -d --no-build --pull never --wait --wait-timeout 180 ;;
  dc) "${DC[@]}" "$@" ;;
  env) echo "export COMPOSE_PROJECT_NAME=$P ENV_FILE=$ENV_FILE BACKUP_AGENT_ENV_FILE=$BACKUP_AGENT_ENV_FILE HOME_ERP_IMAGE=$HOME_ERP_IMAGE HOME_ERP_VERSION=$ver WEB_PORT=$WEB_PORT BACKUP_HOST_DIR=$BACKUP_HOST_DIR DEPLOY=$D/deploy" ;;
esac
